import { Stack, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { DayChip, SortChip, dayOfIso, sortByDate, useDayFilter, useSortDir } from '@/components/DayFilter';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { Banner, Btn, Card, Chips, Empty, Loading, Photo, StatusPill, Tag, usePhotoUrls } from '@/components/ui';
import { cachedBranches, fetchBranches, fetchOrdersByIds, fetchWorkerOrders, searchOrderIds, useLive } from '@/lib/api';
import { matchedProduct, orderMatches } from '@/lib/search';
import { useAuth } from '@/lib/auth';
import { dayLabel, dayOnly, when } from '@/lib/format';
import { C } from '@/lib/theme';
import type { Order } from '@/lib/types';
import { doAction, nextAction, receivedCount } from '@/lib/worker-actions';
import { t, tn } from '@/lib/i18n';
import { LangToggle } from '@/components/Lang';
import { DriverConfirm } from '@/components/DriverPicker';

type Tab = 'all' | 'waiting' | 'stock' | 'done';

export default function Jobs() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const [tab, setTab] = useState<Tab>('waiting');
  const [branch, setBranch] = useState<string>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [driverFor, setDriverFor] = useState<Order | null>(null); // 🚚 which driver took it?
  const live = useLive(fetchWorkerOrders, [], 'worker');
  const [branches, setBranches] = useState(cachedBranches);
  useEffect(() => {
    fetchBranches().then(setBranches).catch(() => {});
  }, []);
  const orders = useMemo(() => live.data ?? [], [live.data]);

  // 🔎 search: instantly in the app (everything on the order), plus the database for the client's
  // phone and old orders. While searching, all tabs are searched together.
  const [q, setQ] = useState('');
  const query = q.trim();
  const [server, setServer] = useState<{ q: string; ids: string[]; extra: Order[] }>({ q: '', ids: [], extra: [] });
  useEffect(() => {
    if (query.length < 2) return;
    const timer = setTimeout(async () => {
      const ids = await searchOrderIds(query);
      const known = new Set(orders.map((o) => o.id));
      const extra = await fetchOrdersByIds(ids.filter((id) => !known.has(id)));
      setServer({ q: query, ids, extra });
    }, 400);
    return () => clearTimeout(timer);
  }, [query, orders]);
  const results = useMemo(() => {
    if (!query) return [];
    const serverIds = new Set(server.q === query ? server.ids : []);
    const pool = [...orders, ...(server.q === query ? server.extra : [])];
    const rank = (o: Order) => (o.status === 'pending' ? 0 : o.status === 'in_stock' ? 1 : 2);
    return pool
      .filter((o) => (branch === 'all' || o.branch_id === branch) && (orderMatches(o, query) || serverIds.has(o.id)))
      .sort((a, b) => rank(a) - rank(b) || (b.delivered_at ?? b.created_at).localeCompare(a.delivered_at ?? a.created_at));
  }, [query, orders, server, branch]);
  const searching = !!query;

  // 📅 day the order was made: today on open, ✕ = every day (search looks at every day)
  const dayF = useDayFilter();
  const { day } = dayF;
  const marked = useMemo(() => new Set(orders.filter((o) => branch === 'all' || o.branch_id === branch).map((o) => dayOfIso(o.created_at))), [orders, branch]);
  const lists = useMemo(() => {
    const inBranch = (o: Order) => (branch === 'all' || o.branch_id === branch) && (!day || dayOfIso(o.created_at) === day);
    const waiting = orders.filter((o) => o.status === 'pending' && inBranch(o));
    const stock = orders.filter((o) => o.status === 'in_stock' && inBranch(o));
    const done = orders.filter((o) => o.status === 'delivered' && inBranch(o));
    return { all: [...waiting, ...stock, ...done], waiting, stock, done };
  }, [orders, branch, day]);
  const sort = useSortDir();
  // History by delivery day, the rest by the day the order was made
  const shown = useMemo(
    () => (searching ? results : sortByDate(lists[tab], sort.dir, (o) => (tab === 'done' ? (o.delivered_at ?? o.created_at) : o.created_at))),
    [searching, results, lists, tab, sort.dir],
  );
  // History: grouped by delivery day, newest first
  type Row = Order | { header: string; n: number };
  const rows = useMemo<Row[]>(() => {
    if (searching || tab !== 'done') return shown;
    const out: Row[] = [];
    let last = '';
    for (const o of shown) {
      const day = dayLabel(o.delivered_at);
      if (day !== last) {
        out.push({ header: day, n: shown.filter((x) => dayLabel(x.delivered_at) === day).length });
        last = day;
      }
      out.push(o);
    }
    return out;
  }, [shown, tab, searching]);
  const thumbs = usePhotoUrls(shown.slice(0, 40).map((o) => o.items?.[0]?.photos[0]).filter((p): p is string => !!p));


  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: t('Hi {0} 🔧', [profile?.full_name.split(' ')[0] ?? '']),
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 6 }}>
              <LangToggle />
              <Pressable onPress={signOut} hitSlop={10}>
                <Text style={{ color: C.wine, fontWeight: '700' }}>{t('Log out')}</Text>
              </Pressable>
            </View>
          ),
        }}
      />
      <FlatList
        data={rows}
        keyExtractor={(o) => ('header' in o ? `h-${o.header}` : o.id)}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <View style={{ marginBottom: 14, gap: 10 }}>
            {live.error ? <Banner tone="warn" text={t('No internet. Connect to update orders.')} /> : null}
            <Btn title={t('📥 Warehouse arrivals (no client)')} kind="soft" onPress={() => router.push('/arrivals')} />
            <View style={st.searchWrap}>
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={t('🔎 Search: client, phone, product, color, factory, branch...')}
                placeholderTextColor="#A9A1A0"
                style={st.search}
                returnKeyType="search"
                autoCorrect={false}
              />
              {q ? (
                <Pressable onPress={() => setQ('')} hitSlop={10} style={st.clear}>
                  <Text style={st.clearTxt}>✕</Text>
                </Pressable>
              ) : null}
            </View>
            {searching ? (
              <Text style={st.found}>{tn(results.length, '🔎 1 order found (all tabs)', '🔎 {0} orders found (all tabs)')}</Text>
            ) : (
            <Chips<Tab>
              leading={
                <>
                  <DayChip day={day} onChange={dayF.setDay} marked={marked} />
                  <SortChip dir={sort.dir} onChange={sort.setDir} />
                </>
              }
              value={tab}
              onChange={setTab}
              options={[
                { value: 'all', label: t('All {0}', [lists.all.length]) },
                { value: 'waiting', label: t('⏳ From factory {0}', [lists.waiting.length]) },
                { value: 'stock', label: t('📦 In stock {0}', [lists.stock.length]) },
                { value: 'done', label: t('📜 History') },
              ]}
            />
            )}
            {branches.length ? (
              <Chips
                value={branch}
                onChange={setBranch}
                options={[{ value: 'all', label: t('All branches') }, ...branches.map((b) => ({ value: b.id, label: t(b.name) }))]}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          searching ? (
            <Empty title={t('Nothing found')} text={t('Try another word: part of the client name, a product, a color, a factory, or 6+ digits of the phone.')} />
          ) : live.data ? (
            <Empty
              title={tab === 'all' ? t('Nothing here') : tab === 'waiting' ? t('Nothing waiting from factories 🎉') : tab === 'stock' ? t('Nothing in stock to deliver') : t('Nothing delivered lately')}
              text={day ? t('No orders made on this day. Tap ✕ on 📅 to see every day, or pick another day.') : tab === 'all' || tab === 'waiting' ? undefined : tab === 'stock' ? t('Orders land here when all their products are switched ON.') : t('Delivered orders of the last 3 months show here, by day.')}
            />
          ) : live.error ? undefined : (
            <Loading />
          )
        }
        renderItem={({ item: row }) => {
          if ('header' in row)
            return (
              <View style={st.dayRow}>
                <Text style={st.day}>📅 {row.header}</Text>
                <Text style={st.dayN}>{tn(row.n, '1 order', '{0} orders')}</Text>
              </View>
            );
          const o = row;
          const a = nextAction(o);
          const rc = receivedCount(o);
          const first = o.items?.[0]?.photos[0];
          return (
            <Card onPress={() => router.push(`/job/${o.id}`)}>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Photo uri={thumbs[first ?? '']} cacheKey={first} size={70} />
                <View style={{ flex: 1 }}>
                  <View style={st.top}>
                    <Text style={st.no}>{o.order_no}</Text>
                    <StatusPill status={o.status} />
                  </View>
                  <Text style={st.title} numberOfLines={2}>
                    {o.title}
                  </Text>
                  <Text style={st.client}>👤 {o.client_name}</Text>
                  {searching ? <SearchHint o={o} q={query} /> : null}
                  <View style={[st.top, { marginTop: 6, justifyContent: 'flex-start', gap: 6, flexWrap: 'wrap' }]}>
                    <BranchTag id={o.branch_id} name={o.branch?.name} />
                    <Tag text={tn(o.items?.length ?? 0, '1 item', '{0} items')} />
                    {o.factory_date && o.status === 'pending' ? <Tag text={`🏭 ${dayOnly(o.factory_date)}`} /> : null}
                    {o.delivery_date && o.status !== 'delivered' ? <Tag text={`🚚 ${dayOnly(o.delivery_date)}`} /> : null}
                  </View>
                  {o.status !== 'delivered' ? <ReceivedProgress {...rc} compact /> : null}
                  {o.status === 'delivered' ? <Text style={st.meta}>{t('Delivered {0} by {1}', [when(o.delivered_at), o.taker?.full_name ?? '—'])}</Text> : null}
                </View>
              </View>
              {a ? (
                <Btn
                  title={a.label}
                  kind="primary"
                  style={{ marginTop: 12 }}
                  busy={busy === o.id}
                  onPress={async () => {
                    if (a.needsDriver) return setDriverFor(o);
                    setBusy(o.id);
                    await doAction(a);
                    await live.reload();
                    setBusy(null);
                  }}
                />
              ) : null}
            </Card>
          );
        }}
      />
      {driverFor ? (
        <DriverConfirm
          title={t('🚚 Which driver took it?')}
          sub={t('{0} · {1}', [driverFor.order_no ?? '', driverFor.client_name])}
          initial={driverFor.driver_id}
          confirmLabel={(n) => t('✓ On the truck with {0}', [n])}
          onConfirm={async (id) => {
            await nextAction(driverFor)?.run(id);
            await live.reload();
          }}
          onClose={() => setDriverFor(null)}
        />
      ) : null}
    </View>
  );
}

// why this order came up: the product that matched, or the phone (never shown)
function SearchHint({ o, q }: { o: Order; q: string }) {
  if (orderMatches(o, q)) {
    const p = matchedProduct(o, q);
    return p ? <Text style={st.hint}>{t('🔎 Product: {0}', [p])}</Text> : null;
  }
  return <Text style={st.hint}>{t('🔎 Matches the client’s phone number')}</Text>;
}

const st = StyleSheet.create({
  searchWrap: { justifyContent: 'center' },
  search: { borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, paddingEnd: 40, fontSize: 16, backgroundColor: C.white, color: C.ink },
  clear: { position: 'absolute', end: 12, padding: 4 },
  clearTxt: { fontSize: 16, color: C.muted, fontWeight: '800' },
  found: { fontSize: 14, fontWeight: '700', color: C.wine },
  hint: { fontSize: 13, color: C.wine, marginTop: 3, fontWeight: '600' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  no: { fontWeight: '800', color: C.wine, fontSize: 14, letterSpacing: 0.5 },
  title: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  client: { fontSize: 14, color: C.muted, marginTop: 2 },
  meta: { fontSize: 12, color: C.muted, marginTop: 6 },
  dayRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, marginBottom: 8 },
  day: { fontSize: 15, fontWeight: '800', color: C.ink },
  dayN: { fontSize: 13, color: C.muted, fontWeight: '600' },
});
