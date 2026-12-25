import { Redirect, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { DayChip, SortChip, dayOfIso, sortByDate, useDayFilter, useSortDir } from '@/components/DayFilter';
import { Banner, Btn, Card, Chips, Empty, Loading, Photo, StatusPill, Tag, usePhotoUrls } from '@/components/ui';
import { cachedBranches, fetchBranchMoney, fetchBranchOrders, fetchOrdersByIds, fetchSentItemIds, searchOrderIds, useLive, type Money } from '@/lib/api';
import { orderMatches } from '@/lib/search';
import { useAuth } from '@/lib/auth';
import { money, when } from '@/lib/format';
import { discardFromOutbox, isNetworkMessage, syncOutbox, useOutbox } from '@/lib/outbox';
import { ask } from '@/lib/dialog';
import { friendlyError } from '@/lib/supabase';
import { useUnread } from '@/lib/unread';
import { C, R } from '@/lib/theme';
import { ownerLike, type Order, type OrderStatus } from '@/lib/types';
import { titleFromItems } from '@/lib/drafts';
import { receivedCount } from '@/lib/worker-actions';
import { t, tn } from '@/lib/i18n';
import { LangToggle } from '@/components/Lang';
import { DriverPicker } from '@/components/DriverPicker';

type Filter = 'all' | OrderStatus | 'factory' | 'owed';

export default function Orders() {
  const router = useRouter();
  const { branchId, profile, signOut } = useAuth();
  const isEmployee = profile?.role === 'employee';
  const branch = cachedBranches().find((b) => b.id === branchId);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [driverFor, setDriverFor] = useState<Order | null>(null);
  const canChooseDriver = ownerLike(profile?.role); // + the 🚚 delivery supervisor in his own screen
  const live = useLive(() => (branchId ? fetchBranchOrders(branchId) : Promise.resolve([] as Order[])), [branchId], `owner-${branchId}`);
  const waiting = useOutbox().filter((j) => j.draft.branch_id === branchId);
  const unread = useUnread();

  const orders = useMemo(() => live.data ?? [], [live.data]);

  // money per order (owner only): refreshed with the list and when coming back to this screen
  const [cash, setCash] = useState<Record<string, Money>>({});
  const loadCash = useCallback(() => {
    if (!branchId || !live.data) return;
    fetchBranchMoney(branchId, live.data)
      .then(setCash)
      .catch(() => {});
  }, [branchId, live.data]);
  useEffect(() => {
    loadCash();
  }, [loadCash]);
  useFocusEffect(loadCash);
  const owes = useCallback((o: Order) => (cash[o.id]?.balance ?? 0) > 0.001, [cash]);

  // 🏭 Pending is split: ⏳ not sent to the factory yet (someone must order it) / 🏭 every product sent, waiting
  const pendingKey = useMemo(() => orders.filter((o) => o.status === 'pending').map((o) => o.id).join(','), [orders]);
  const sentLive = useLive(() => fetchSentItemIds(pendingKey ? pendingKey.split(',') : []), [pendingKey], `sent-${branchId ?? ''}`, 'factory_sends');
  const sentSet = useMemo(() => new Set(sentLive.data ?? []), [sentLive.data]);
  const sentOf = useCallback(
    (o: Order) => {
      const items = o.items ?? [];
      return { sent: items.filter((i) => sentSet.has(i.id)).length, total: items.length };
    },
    [sentSet],
  );
  const atFactory = useCallback((o: Order) => {
    if (o.status !== 'pending') return false;
    const s = sentOf(o);
    return s.total > 0 && s.sent === s.total;
  }, [sentOf]);

  // 📅 day the order was made: today on open, ✕ = every day (search looks at every day)
  const dayF = useDayFilter();
  const { day } = dayF;
  const marked = useMemo(() => new Set(orders.map((o) => dayOfIso(o.created_at))), [orders]);
  const dayOrders = useMemo(() => (day ? orders.filter((o) => dayOfIso(o.created_at) === day) : orders), [orders, day]);
  const counts = useMemo(() => {
    const c = { all: dayOrders.length, pending: 0, factory: 0, in_stock: 0, delivered: 0, owed: 0, owedSum: 0 };
    dayOrders.forEach((o) => {
      c[atFactory(o) ? 'factory' : o.status]++;
      if (owes(o)) {
        c.owed++;
        c.owedSum += cash[o.id].balance;
      }
    });
    return c;
  }, [dayOrders, owes, cash, atFactory]);

  // 🔎 search: everything in the order (Arabic ↔ English names too), and the database for the client's
  // phone and old orders that are no longer in the list
  const query = q.trim();
  const [server, setServer] = useState<{ q: string; ids: string[]; extra: Order[] }>({ q: '', ids: [], extra: [] });
  useEffect(() => {
    if (query.length < 2) return;
    const timer = setTimeout(async () => {
      const ids = await searchOrderIds(query);
      const known = new Set(orders.map((o) => o.id));
      const extra = (await fetchOrdersByIds(ids.filter((id) => !known.has(id)))).filter((o) => o.branch_id === branchId);
      setServer({ q: query, ids, extra });
    }, 400);
    return () => clearTimeout(timer);
  }, [query, orders, branchId]);
  const sort = useSortDir();
  const shown = useMemo(() => {
    const hits = new Set(server.q === query ? server.ids : []);
    const pool = query && server.q === query ? [...orders, ...server.extra] : query ? orders : dayOrders;
    const list = pool.filter(
      (o) =>
        (filter === 'all' ||
          (filter === 'owed' ? owes(o) : filter === 'factory' ? atFactory(o) : filter === 'pending' ? o.status === 'pending' && !atFactory(o) : o.status === filter)) &&
        (!query || orderMatches(o, query) || hits.has(o.id)),
    );
    return sortByDate(list, sort.dir, (o) => o.created_at);
  }, [orders, dayOrders, filter, query, owes, server, sort.dir, atFactory]);

  const thumbs = usePhotoUrls(shown.slice(0, 40).map((o) => o.items?.[0]?.photos[0]).filter((p): p is string => !!p));

  if (!branchId) return <Redirect href="/branches" />;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: branch?.name ? t(branch.name) : t('Orders'),
          // smaller title so the 📅 🏭 🚚 🔔 👥 icons fit on narrow iPhones
          headerTitle: () => (
            <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '800', color: C.ink, maxWidth: 130 }}>
              {branch?.name ? t(branch.name) : t('Orders')}
            </Text>
          ),
          headerLeft: () =>
            isEmployee ? null : (
              <Pressable onPress={() => router.replace('/branches')} hitSlop={10}>
                <Text style={[st.headBtn, { fontSize: 20 }]} accessibilityLabel={t('Change branch')}>⇄</Text>
              </Pressable>
            ),
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginHorizontal: 2 }}>
              <LangToggle compact />
              <Pressable onPress={() => router.push(`/calendar?branch=${branchId ?? ''}`)} hitSlop={10} accessibilityLabel={t('📅 Calendars')}>
                <Text style={st.headBtn}>📅</Text>
              </Pressable>
              <Pressable onPress={() => router.push('/factories')} hitSlop={10}>
                <Text style={st.headBtn}>🏭</Text>
              </Pressable>
              {!isEmployee ? (
                <Pressable onPress={() => router.push('/drivers')} hitSlop={10}>
                  <Text style={st.headBtn}>🚚</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => router.push('/activity')} hitSlop={10}>
                <Text style={st.headBtn}>🔔</Text>
                {unread ? (
                  <View style={st.badge}>
                    <Text style={st.badgeText}>{unread > 99 ? '99+' : unread}</Text>
                  </View>
                ) : null}
              </Pressable>
              {isEmployee ? (
                <Pressable onPress={signOut} hitSlop={10}>
                  <Text style={st.headBtn}>{t('Log out')}</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => router.push('/workers')} hitSlop={10}>
                  <Text style={st.headBtn}>👥</Text>
                </Pressable>
              )}
            </View>
          ),
        }}
      />
      <FlatList
        data={shown}
        keyExtractor={(o) => o.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <View>
            {live.error && !live.data ? <Banner tone="warn" text={t('No internet: showing what is saved on this phone.')} /> : null}
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
              <Btn title={t('📥 Warehouse')} kind="soft" style={{ flex: 1 }} onPress={() => router.push('/warehouse')} />
              <Btn title={isEmployee ? t('🧾 My orders') : t('🧾 Order history')} kind="soft" style={{ flex: 1 }} onPress={() => router.push(`/sales?branch=${branchId ?? ''}`)} />
            </View>
            {waiting.map((j) => (
              <Card key={j.draft.id} style={st.waiting} onPress={() => router.push(`/order/edit/${j.draft.id}`)}>
                <Text style={st.waitTitle}>{isNetworkMessage(j.lastError) ? t('⏳ Waiting for internet') : t('⚠️ Not uploaded yet')}</Text>
                <Text style={st.client}>{j.draft.client_name || t('No name')}</Text>
                <Text style={st.title}>{titleFromItems(j.draft.items)}</Text>
                <Text style={st.meta}>{t('Saved on this phone {0} · uploads by itself', [when(j.savedAt)])}</Text>
                {!isNetworkMessage(j.lastError) ? (
                  <Text style={[st.meta, { color: C.danger }]}>{friendlyError({ message: j.lastError })}</Text>
                ) : null}
                <Btn title={t('🔄 Try again now')} kind="soft" style={{ marginTop: 10 }} onPress={() => void syncOutbox().then(() => live.reload())} />
                {j.orderCreated && /EDIT_LOCKED|MONEY_LOCKED/.test(j.lastError ?? '') ? (
                  <Btn
                    title={t('Cancel these changes')}
                    kind="ghost"
                    style={{ marginTop: 8 }}
                    onPress={async () => {
                      if (await ask(t('Cancel these changes?'), t('The order stays as it is online. Your changes on this phone are deleted.'), t('Cancel changes'), true)) {
                        discardFromOutbox(j.draft.id);
                        void live.reload();
                      }
                    }}
                  />
                ) : null}
              </Card>
            ))}
            <TextInput value={q} onChangeText={setQ} placeholder={t('Search client, order no, worker...')} placeholderTextColor="#A9A1A0" style={st.search} />
            <Chips<Filter>
              leading={
                <>
                  <DayChip day={day} onChange={dayF.setDay} marked={marked} />
                  <SortChip dir={sort.dir} onChange={sort.setDir} />
                </>
              }
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: t('All {0}', [counts.all]) },
                { value: 'pending', label: t('⏳ Pending {0}', [counts.pending]) },
                { value: 'factory', label: t('🏭 At factory {0}', [counts.factory]) },
                { value: 'in_stock', label: t('In Stock {0}', [counts.in_stock]) },
                { value: 'delivered', label: t('Delivered {0}', [counts.delivered]) },
                { value: 'owed', label: t('💰 Owed {0}', [counts.owed]) },
              ]}
            />
            {filter === 'owed' && counts.owed ? (
              <View style={st.owedBox}>
                <Text style={st.owedText}>
                  {tn(counts.owed, '1 order still owes', '{0} orders still owe') + ' '}<Text style={{ fontWeight: '900' }}>{money(counts.owedSum)}</Text>
                </Text>
              </View>
            ) : null}
            <View style={{ height: 14 }} />
          </View>
        }
        ListEmptyComponent={
          live.data ? (
            <Empty title={orders.length ? t('Nothing matches') : t('No orders yet')} text={!orders.length ? t('Tap "New order" to create the first one.') : day && !query ? t('No orders made on this day. Tap ✕ on 📅 to see every day, or pick another day.') : undefined} />
          ) : (
            <Loading />
          )
        }
        renderItem={({ item: o }) => (
          <OrderRow
            o={o}
            cash={cash[o.id]}
            thumb={thumbs[o.items?.[0]?.photos[0] ?? '']}
            onPress={() => router.push(`/order/${o.id}`)}
            onDriver={canChooseDriver ? () => setDriverFor(o) : undefined}
            sent={o.status === 'pending' && sentLive.data ? sentOf(o) : undefined}
          />
        )}
      />
      {driverFor ? <DriverPicker order={driverFor} onClose={() => setDriverFor(null)} onDone={() => void live.reload()} /> : null}
      <View style={st.fabWrap}>
        <Btn title={t('＋ New order')} big onPress={() => router.push('/order/new')} />
      </View>
    </View>
  );
}

function OrderRow({
  o,
  cash,
  thumb,
  onPress,
  onDriver,
  sent,
}: {
  o: Order;
  cash?: Money;
  thumb?: string;
  onPress: () => void;
  onDriver?: () => void;
  sent?: { sent: number; total: number };
}) {
  const first = o.items?.[0]?.photos[0];
  const rc = receivedCount(o);
  return (
    <Card onPress={onPress} style={rc.issues && o.status !== 'delivered' ? { borderColor: '#F2C3BC', borderWidth: 1.5 } : undefined}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Photo uri={thumb} cacheKey={first} size={64} />
        <View style={{ flex: 1 }}>
          <View style={st.top}>
            <Text style={st.no}>{o.order_no}</Text>
            <StatusPill status={o.status} />
          </View>
          <Text style={st.client}>{o.client_name}</Text>
          <Text style={st.title} numberOfLines={1}>
            {o.title}
          </Text>
          <View style={[st.top, { marginTop: 6 }]}>
            {o.status === 'delivered' ? (
              <Tag text={`✓ ${o.taker?.full_name ?? t('Delivered')}`} color="#1E7A43" bg="#E2F4E9" />
            ) : rc.total ? (
              <Tag text={t('📦 {0}/{1} received', [rc.got, rc.total])} color={rc.got === rc.total ? '#1E7A43' : C.ink} bg={rc.got === rc.total ? '#E2F4E9' : C.sandSoft} />
            ) : (
              <Tag text={t('Waiting')} />
            )}
            <Text style={st.meta}>{when(o.updated_at)}</Text>
          </View>
          {sent && sent.total ? (
            <View style={{ marginTop: 6 }}>
              {sent.sent === 0 ? (
                <Tag text={t('🏭 Not sent to factory yet')} color={C.white} bg="#B5651D" />
              ) : sent.sent < sent.total ? (
                <Tag text={t('🏭 {0}/{1} sent to factory', [sent.sent, sent.total])} color="#8A4B12" bg="#FBE7D3" />
              ) : (
                <Tag text={t('🏭 At the factory')} color="#5B4A8A" bg="#ECE7F8" />
              )}
            </View>
          ) : null}
          {rc.issues && o.status !== 'delivered' ? (
            <View style={{ marginTop: 6 }}>
              <Tag text={tn(rc.issues, '⚠️ 1 problem reported', '⚠️ {0} problems reported')} color={C.white} bg={C.danger} />
            </View>
          ) : null}
          {cash && cash.total > 0 ? (
            <View style={{ marginTop: 6 }}>
              {cash.balance > 0.001 ? (
                <Tag
                  text={t('💰 Owes {0}', [money(cash.balance)])}
                  color={o.status === 'delivered' ? C.white : '#8A5A00'}
                  bg={o.status === 'delivered' ? C.danger : '#FDF1D8'}
                />
              ) : (
                <Tag text={t('✓ Paid')} color="#1E7A43" bg="#E2F4E9" />
              )}
            </View>
          ) : null}
          {/* 🚚 the driver: owner / supervisor tap to choose (emergencies); employees only see it */}
          {onDriver ? (
            <Pressable onPress={onDriver} hitSlop={6} style={[st.driver, !o.driver && st.driverEmpty]}>
              <Text style={[st.driverTxt, !o.driver && { color: C.wine }]} numberOfLines={1}>
                {o.driver ? t('🚚 {0}', [o.driver.name]) : t('🚚 Choose driver')}
              </Text>
            </Pressable>
          ) : o.status !== 'delivered' || o.driver ? (
            <View style={[st.driver, !o.driver && { backgroundColor: C.white, borderColor: C.line }]}>
              <Text style={[st.driverTxt, !o.driver && { color: C.muted }]} numberOfLines={1}>
                {o.driver ? t('🚚 {0}', [o.driver.name]) : t('🚚 No driver yet')}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Card>
  );
}

const st = StyleSheet.create({
  headBtn: { color: C.wine, fontWeight: '700', fontSize: 15, paddingHorizontal: 3 },
  driver: { alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#EEF2F7', borderWidth: 1.5, borderColor: '#EEF2F7' },
  driverEmpty: { backgroundColor: C.white, borderColor: C.wine, borderStyle: 'dashed' },
  driverTxt: { fontSize: 13, fontWeight: '800', color: '#2C3E57' },
  badge: { position: 'absolute', top: -6, right: -8, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { color: C.white, fontSize: 11, fontWeight: '800' },
  search: { borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, marginBottom: 12, color: C.ink },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  no: { fontWeight: '800', color: C.wine, fontSize: 14, letterSpacing: 0.5 },
  client: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  title: { fontSize: 14, color: C.muted, marginTop: 1 },
  meta: { fontSize: 12, color: C.muted },
  waiting: { backgroundColor: '#FFFBF2', borderColor: '#F1D9A6' },
  waitTitle: { fontWeight: '800', color: '#8A5A00', marginBottom: 2 },
  owedBox: { backgroundColor: '#FDF1D8', borderRadius: R.md, padding: 12, marginTop: 12 },
  owedText: { color: '#8A5A00', fontSize: 15, fontWeight: '600' },
  fabWrap: { position: 'absolute', left: 16, right: 16, bottom: 28 },
});
