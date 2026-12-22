// 🚚 Delivery supervisor: every order of the 3 branches, by delivery date, and who drives it.
// His only job: choose / change the driver. No prices, no editing orders.
import { Stack, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { DayChip, SortChip, dayOfIso, sortByDate, useDayFilter, useSortDir } from '@/components/DayFilter';
import { DriverPicker } from '@/components/DriverPicker';
import { LangToggle } from '@/components/Lang';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { Banner, Card, Chips, Empty, Loading, StatusPill } from '@/components/ui';
import { cachedBranches, fetchBranches, fetchDeliveryInfo, fetchDispatchOrders, localDay, useLive, type DeliveryInfo } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dayOnly, longDay } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { orderMatches } from '@/lib/search';
import { C, R } from '@/lib/theme';
import type { Order } from '@/lib/types';
import { receivedCount } from '@/lib/worker-actions';

type Tab = 'all' | 'none' | 'set' | 'done';
type Row = { kind: 'head'; key: string; text: string; late?: boolean } | { kind: 'order'; key: string; o: Order };

export default function Dispatch() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const live = useLive(fetchDispatchOrders, [], 'dispatch');
  const orders = useMemo(() => live.data ?? [], [live.data]);
  const [tab, setTab] = useState<Tab>('none');
  const [branch, setBranch] = useState('all');
  const [q, setQ] = useState('');
  const [picking, setPicking] = useState<Order | null>(null);
  const [branches, setBranches] = useState(cachedBranches);
  useEffect(() => {
    fetchBranches()
      .then(setBranches)
      .catch(() => {});
  }, []);

  // where to deliver (address + phone only)
  const [info, setInfo] = useState<Record<string, DeliveryInfo>>({});
  const idsKey = orders.map((o) => o.id).join(',');
  useEffect(() => {
    if (!idsKey) return;
    fetchDeliveryInfo(idsKey.split(','))
      .then(setInfo)
      .catch(() => {});
  }, [idsKey]);

  const [today] = useState(() => localDay(new Date()));
  const [tomorrow] = useState(() => localDay(new Date(Date.now() + 864e5)));
  // 📅 day the order was made: today on open, ✕ = every day (search looks at every day)
  const dayF = useDayFilter();
  const { day } = dayF;
  const marked = useMemo(() => new Set(orders.filter((o) => branch === 'all' || o.branch_id === branch).map((o) => dayOfIso(o.created_at))), [orders, branch]);
  const searching = !!q.trim();
  const lists = useMemo(() => {
    const mine = orders.filter((o) => (branch === 'all' || o.branch_id === branch) && (searching || !day || dayOfIso(o.created_at) === day));
    const open = mine.filter((o) => o.status !== 'delivered');
    return { all: mine, none: open.filter((o) => !o.driver), set: open.filter((o) => !!o.driver), done: mine.filter((o) => o.status === 'delivered') };
  }, [orders, branch, day, searching]);

  const sort = useSortDir();
  // grouped by delivery date: late, today, tomorrow, then each day, then "no date"
  const rows = useMemo<Row[]>(() => {
    const query = q.trim();
    const byDate = (o: Order) => (tab === 'done' ? (o.delivered_at ?? o.created_at) : o.created_at);
    const list = sortByDate(lists[tab], sort.dir, byDate).filter((o) => !query || orderMatches(o, query) || `${info[o.id]?.client_address ?? ''} ${info[o.id]?.client_phone ?? ''}`.toLowerCase().includes(query.toLowerCase()));
    if (tab === 'done' || tab === 'all') return list.map((o) => ({ kind: 'order', key: o.id, o }));
    const byDay = new Map<string, Order[]>();
    for (const o of list) {
      const k = !o.delivery_date ? 'zz-none' : o.delivery_date < today ? '0-late' : o.delivery_date;
      byDay.set(k, [...(byDay.get(k) ?? []), o]);
    }
    const out: Row[] = [];
    for (const k of [...byDay.keys()].sort()) {
      const items = byDay.get(k)!; // already newest/oldest first
      const text =
        k === '0-late'
          ? t('⚠️ Late (date passed)')
          : k === 'zz-none'
            ? t('No delivery date yet')
            : k === today
              ? t('Today · {0}', [longDay(k)])
              : k === tomorrow
                ? t('Tomorrow · {0}', [longDay(k)])
                : longDay(k);
      out.push({ kind: 'head', key: `h-${k}`, text: `${text}  ·  ${items.length}`, late: k === '0-late' });
      for (const o of items) out.push({ kind: 'order', key: o.id, o });
    }
    return out;
  }, [lists, tab, q, info, today, tomorrow, sort.dir]);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: t('🚚 Drivers for orders'),
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 4 }}>
              <LangToggle compact />
              <Pressable onPress={signOut} hitSlop={10}>
                <Text style={{ color: C.wine, fontWeight: '700' }}>{t('Log out')}</Text>
              </Pressable>
            </View>
          ),
        }}
      />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        contentContainerStyle={{ padding: 16, paddingBottom: 50 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 6 }}>
            <Text style={st.hi}>{t('Hi {0} 🚚', [profile?.full_name?.split(' ')[0] ?? ''])}</Text>
            {live.error && !live.data ? <Banner tone="warn" text={t('No internet. Pull down to try again.')} /> : null}
            {lists.none.length ? (
              <Banner tone="warn" text={tn(lists.none.length, '1 order has no driver yet', '{0} orders have no driver yet')} />
            ) : null}
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={t('🔎 Search: client, area, product, order no...')}
              placeholderTextColor="#A9A1A0"
              style={st.search}
              autoCorrect={false}
            />
            <View style={st.filters}>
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
                  { value: 'none', label: t('🚚 No driver {0}', [lists.none.length]) },
                  { value: 'set', label: t('✅ Has a driver {0}', [lists.set.length]) },
                  { value: 'done', label: t('📜 Delivered') },
                ]}
              />
              <View style={st.divider} />
              <Text style={st.filterLabel}>{t('📍 Branch')}</Text>
              <Chips value={branch} onChange={setBranch} options={[{ value: 'all', label: t('All branches') }, ...branches.map((b) => ({ value: b.id, label: t(b.name) }))]} />
            </View>
            {!live.data && !live.error ? <Loading /> : null}
          </View>
        }
        ListEmptyComponent={
          live.data ? (
            <Empty
              title={tab === 'none' ? t('Every order has a driver 👍') : t('Nothing here')}
              text={day && !searching ? t('No orders made on this day. Tap ✕ on 📅 to see every day, or pick another day.') : tab === 'none' ? t('New orders show up here so you can choose their driver.') : undefined}
            />
          ) : undefined
        }
        renderItem={({ item: r }) =>
          r.kind === 'head' ? (
            <Text style={[st.head, r.late && { color: C.danger }]}>{r.text}</Text>
          ) : (
            <DispatchCard o={r.o} info={info[r.o.id]} today={today} onPress={() => router.push(`/dispatch/${r.o.id}`)} onDriver={() => setPicking(r.o)} />
          )
        }
      />
      {picking ? <DriverPicker order={picking} onClose={() => setPicking(null)} onDone={() => void live.reload()} /> : null}
    </View>
  );
}

function DispatchCard({ o, info, today, onPress, onDriver }: { o: Order; info?: DeliveryInfo; today: string; onPress: () => void; onDriver: () => void }) {
  const rc = receivedCount(o);
  const late = !!o.delivery_date && o.delivery_date < today && o.status !== 'delivered';
  return (
    <Card onPress={onPress} style={late ? { borderColor: '#F2C3BC', borderWidth: 1.5 } : undefined}>
      <View style={st.top}>
        <Text style={st.no}>{o.order_no}</Text>
        <StatusPill status={o.status} />
      </View>
      <Text style={st.client}>👤 {o.client_name}</Text>
      {info?.client_address ? (
        <Text style={st.addr} numberOfLines={2}>
          📍 {info.client_address}
        </Text>
      ) : null}
      <Text style={st.title} numberOfLines={1}>
        {o.title}
      </Text>
      <View style={[st.top, { justifyContent: 'flex-start', gap: 6, marginTop: 6, flexWrap: 'wrap' }]}>
        <BranchTag id={o.branch_id} name={o.branch?.name} />
        {o.delivery_date && late ? <Text style={[st.meta, { color: C.danger }]}>{t('Was due {0}', [dayOnly(o.delivery_date)])}</Text> : null}
      </View>
      {o.status !== 'delivered' ? <ReceivedProgress {...rc} compact /> : null}
      <Pressable onPress={onDriver} hitSlop={6} style={[st.driver, !o.driver && st.driverEmpty]}>
        <Text style={[st.driverTxt, !o.driver && { color: C.white }]} numberOfLines={1}>
          {o.driver ? t('🚚 {0} · change', [o.driver.name]) : t('🚚 Choose a driver')}
        </Text>
      </Pressable>
    </Card>
  );
}

const st = StyleSheet.create({
  hi: { fontSize: 22, fontWeight: '800', color: C.ink },
  search: { borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, backgroundColor: C.white, color: C.ink },
  head: { fontSize: 15, fontWeight: '800', color: C.ink, marginTop: 10, marginBottom: 8 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  no: { fontSize: 16, fontWeight: '800', color: C.wine },
  client: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  addr: { fontSize: 14, color: C.ink, marginTop: 3 },
  title: { fontSize: 14, color: C.muted, marginTop: 2 },
  meta: { fontSize: 13, color: C.muted, fontWeight: '600' },
  driver: { marginTop: 10, paddingVertical: 11, borderRadius: R.md, alignItems: 'center', backgroundColor: '#EEF2F7' },
  driverEmpty: { backgroundColor: C.wine },
  driverTxt: { fontSize: 15, fontWeight: '800', color: '#2C3E57' },
  filters: { marginBottom: 16 },
  divider: { height: 1, backgroundColor: C.line, marginVertical: 12 },
  filterLabel: { fontSize: 13, fontWeight: '700', color: C.muted, marginBottom: 8 },
});
