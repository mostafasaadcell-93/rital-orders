// 📦 The accountant watches the stock (look only): what the worker sees, without any button.
import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { DayChip, SortChip, dayOfIso, sortByDate, useDayFilter, useSortDir } from '@/components/DayFilter';
import { AccountantTabs } from '@/components/AccountantTabs';
import { LangToggle } from '@/components/Lang';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { Banner, Btn, Card, Chips, Empty, Loading, Photo, StatusPill, Tag, usePhotoUrls } from '@/components/ui';
import { fetchWorkerOrders, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dayLabel, when } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { C, R } from '@/lib/theme';
import type { Order } from '@/lib/types';
import { receivedCount } from '@/lib/worker-actions';
import { orderMatches } from '@/lib/search';

type Tab = 'all' | 'waiting' | 'stock' | 'done';

export default function StockWatch() {
  const router = useRouter();
  const { signOut } = useAuth();
  const live = useLive(fetchWorkerOrders, [], 'accountant-stock');
  const [tab, setTab] = useState<Tab>('waiting');
  const [branch, setBranch] = useState('all');
  const [q, setQ] = useState('');

  const orders = useMemo(() => live.data ?? [], [live.data]);
  const branches = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of orders) m.set(o.branch_id, o.branch?.name ?? o.branch_id);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [orders]);

  // 📅 day the order was made: today on open, ✕ = every day (search looks at every day)
  const dayF = useDayFilter();
  const { day } = dayF;
  const marked = useMemo(() => new Set(orders.filter((o) => branch === 'all' || o.branch_id === branch).map((o) => dayOfIso(o.created_at))), [orders, branch]);
  const lists = useMemo(() => {
    const s = q.trim().toLowerCase();
    const ok = (o: Order) =>
      (branch === 'all' || o.branch_id === branch) &&
      (s ? orderMatches(o, s) : !day || dayOfIso(o.created_at) === day);
    const waiting = orders.filter((o) => o.status === 'pending' && ok(o));
    const stock = orders.filter((o) => o.status === 'in_stock' && ok(o));
    const done = orders.filter((o) => o.status === 'delivered' && ok(o));
    return { all: [...waiting, ...stock, ...done], waiting, stock, done };
  }, [orders, branch, q, day]);
  const sort = useSortDir();
  // History by delivery day, the rest by the day the order was made
  const shown = useMemo(
    () => sortByDate(lists[tab], sort.dir, (o) => (tab === 'done' ? (o.delivered_at ?? o.created_at) : o.created_at)),
    [lists, tab, sort.dir],
  );
  const problems = orders.filter((o) => o.status !== 'delivered' && receivedCount(o).issues > 0).length;

  type Row = Order | { header: string };
  const rows = useMemo<Row[]>(() => {
    if (tab !== 'done') return shown;
    const out: Row[] = [];
    let last = '';
    for (const o of shown) {
      const d = dayLabel(o.delivered_at);
      if (d !== last) {
        out.push({ header: d });
        last = d;
      }
      out.push(o);
    }
    return out;
  }, [shown, tab]);

  const thumbs = usePhotoUrls(shown.slice(0, 40).map((o) => o.items?.[0]?.photos[0]).filter((p): p is string => !!p));

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: t('📦 Stock'),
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
        keyExtractor={(o) => ('header' in o ? `h-${o.header}` : o.id)}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <>
            <AccountantTabs active="stock" />
            <Text style={st.sub}>{t('Look only: what the stock team is doing, live. Products received from the factories, problems and deliveries.')}</Text>
            <Btn title={t('📥 Warehouse arrivals (no client)')} kind="soft" style={{ marginBottom: 10 }} onPress={() => router.push('/wh')} />
            {problems ? <Banner tone="warn" text={tn(problems, '⚠️ 1 open order has a problem reported', '⚠️ {0} open orders have a problem reported')} /> : null}
            <TextInput value={q} onChangeText={setQ} placeholder={t('Search client, order no, worker...')} placeholderTextColor="#A9A1A0" style={st.search} />
            <View style={st.filters}>
              <Chips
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
              <View style={st.divider} />
              <Text style={st.filterLabel}>{t('📍 Branch')}</Text>
              <Chips value={branch} onChange={setBranch} options={[{ value: 'all', label: t('All branches') }, ...branches.map(([id, name]) => ({ value: id, label: t(name) }))]} />
            </View>
            {live.error ? <Banner tone="error" text={live.error} /> : null}
            {!live.data && !live.error ? <Loading /> : null}
            {live.data && !shown.length ? <Empty title={t('Nothing here')} text={day && !q.trim() ? t('No orders made on this day. Tap ✕ on 📅 to see every day, or pick another day.') : undefined} /> : null}
          </>
        }
        renderItem={({ item: row }) => {
          if ('header' in row) return <Text style={st.day}>📅 {row.header}</Text>;
          const o = row;
          const rc = receivedCount(o);
          const first = o.items?.[0]?.photos[0];
          return (
            <Card onPress={() => router.push(`/stock-order/${o.id}`)} style={rc.issues && o.status !== 'delivered' ? { borderColor: '#F2C3BC', borderWidth: 1.5 } : undefined}>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Photo uri={thumbs[first ?? '']} cacheKey={first} size={64} />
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
                    <BranchTag id={o.branch_id} name={o.branch?.name} />
                    <Text style={st.meta}>{when(o.status === 'delivered' ? o.delivered_at : o.updated_at)}</Text>
                  </View>
                  {o.status !== 'delivered' ? <ReceivedProgress {...rc} compact /> : null}
                  {o.status === 'delivered' ? <Text style={st.meta}>{t('Delivered by {0}', [o.taker?.full_name ?? '—'])}</Text> : null}
                  {rc.issues && o.status !== 'delivered' ? (
                    <View style={{ marginTop: 6 }}>
                      <Tag text={tn(rc.issues, '⚠️ 1 problem reported', '⚠️ {0} problems reported')} color={C.white} bg={C.danger} />
                    </View>
                  ) : null}
                </View>
              </View>
            </Card>
          );
        }}
      />
    </View>
  );
}

const st = StyleSheet.create({
  sub: { fontSize: 14, color: C.muted, marginBottom: 12, lineHeight: 20 },
  filters: { marginBottom: 16 },
  divider: { height: 1, backgroundColor: C.line, marginVertical: 12 },
  filterLabel: { fontSize: 13, fontWeight: '700', color: C.muted, marginBottom: 8 },
  search: { borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, marginBottom: 12, color: C.ink },
  day: { fontSize: 15, fontWeight: '800', color: C.ink, marginTop: 6, marginBottom: 8 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  no: { fontSize: 15, fontWeight: '800', color: C.wine, letterSpacing: 0.5 },
  client: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  title: { fontSize: 14, color: C.muted, marginTop: 2 },
  meta: { fontSize: 12, color: C.muted, marginTop: 4 },
});
