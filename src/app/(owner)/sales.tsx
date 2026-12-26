// 🧾 Order history: every order one employee created (= sold), delivered ones too, newest first, by month.
//   Employee: their own orders ("My orders").
//   Owner / supervisor: choose the branch, then the employee (no "All": one person at a time).
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';

import { DayChip, SortChip, dayOfIso, sortByDate, useDayFilter, useSortDir } from '@/components/DayFilter';
import { Banner, Card, Chips, Empty, Loading, StatusPill, Tag } from '@/components/ui';
import { cachedBranches, fetchBranches, fetchSentItemIds, fetchSoldOrders, fetchWorkers, useLive, type SoldOrder } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { money, monthYear, when } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { norm } from '@/lib/search';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { ownerLike, type Branch, type OrderStatus, type Profile } from '@/lib/types';

type SoldFilter = 'all' | OrderStatus | 'factory' | 'owed';

export default function OrderHistory() {
  const router = useRouter();
  const { profile } = useAuth();
  const isOwner = ownerLike(profile?.role);
  const params = useLocalSearchParams<{ user?: string; branch?: string }>();

  // owner / supervisor: branch -> employee
  const [branches, setBranches] = useState<Branch[]>(cachedBranches);
  const [team, setTeam] = useState<Profile[]>([]);
  const [branchPick, setBranchPick] = useState(params.branch ?? ''); // opens on the branch you were looking at
  const [userPick, setUserPick] = useState(params.user ?? '');
  useEffect(() => {
    if (!isOwner) return;
    fetchBranches()
      .then(setBranches)
      .catch(() => {});
    fetchWorkers()
      .then((all) => setTeam(all.filter((p) => p.role === 'employee')))
      .catch(() => {});
  }, [isOwner]);
  const picked = team.find((p) => p.id === userPick);
  // 'all' = every branch / every employee
  const branch = branchPick === 'all' || branches.some((b) => b.id === branchPick) ? branchPick : (picked?.branch_id ?? branches[0]?.id ?? '');
  const people = team.filter((p) => branch === 'all' || p.branch_id === branch).sort((a, b) => Number(!!a.removed_at) - Number(!!b.removed_at));
  const userId = isOwner ? (userPick === 'all' || people.some((p) => p.id === userPick) ? userPick : (people[0]?.id ?? '')) : (profile?.id ?? '');
  const ids = useMemo(() => (userId === 'all' ? people.map((p) => p.id) : userId ? [userId] : []), [userId, people]);
  const idsKey = ids.join(',');
  const person = isOwner ? people.find((p) => p.id === userId) : profile;
  const branchName = branches.find((b) => b.id === branch)?.name;
  const who = userId === 'all' ? (branch === 'all' || !branchName ? t('👥 Everyone') : t('👥 Everyone in {0}', [t(branchName)])) : person ? `👤 ${person.full_name}` : '';

  const live = useLive(() => (ids.length ? fetchSoldOrders(ids) : Promise.resolve([] as SoldOrder[])), [idsKey], `sold-${idsKey}`, 'orders');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<SoldFilter>('all');
  const everything = useMemo(() => live.data ?? [], [live.data]);
  // 🏭 Pending is split: ⏳ not sent to the factory yet / 🏭 every product sent, waiting (same as the Orders screen)
  const pendingKey = useMemo(() => everything.filter((o) => o.status === 'pending').map((o) => o.id).join(','), [everything]);
  const sentLive = useLive(() => fetchSentItemIds(pendingKey ? pendingKey.split(',') : []), [pendingKey], `sold-sent-${idsKey}`, 'factory_sends');
  const sentSet = useMemo(() => new Set(sentLive.data ?? []), [sentLive.data]);
  const sentOf = useCallback((o: SoldOrder) => ({ sent: o.itemIds.filter((i) => sentSet.has(i)).length, total: o.itemIds.length }), [sentSet]);
  const atFactory = useCallback(
    (o: SoldOrder) => {
      if (o.status !== 'pending') return false;
      const s = sentOf(o);
      return s.total > 0 && s.sent === s.total;
    },
    [sentOf],
  );
  // 📅 day the order was made: today on open, ✕ = every day (the stats card always counts every day)
  const dayF = useDayFilter();
  const { day } = dayF;
  const marked = useMemo(() => new Set(everything.map((o) => dayOfIso(o.created_at))), [everything]);
  const all = useMemo(() => (day && !q.trim() ? everything.filter((o) => dayOfIso(o.created_at) === day) : everything), [everything, day, q]);
  const counts = useMemo(
    () => ({
      pending: all.filter((o) => o.status === 'pending' && !atFactory(o)).length,
      factory: all.filter(atFactory).length,
      in_stock: all.filter((o) => o.status === 'in_stock').length,
      delivered: all.filter((o) => o.status === 'delivered').length,
      owed: all.filter((o) => o.balance > 0.001).length,
    }),
    [all, atFactory],
  );
  const sort = useSortDir();
  const list = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    const out = all.filter((o) => {
      if (filter === 'owed' && !(o.balance > 0.001)) return false;
      if (filter === 'factory' && !atFactory(o)) return false;
      if (filter === 'pending' && (o.status !== 'pending' || atFactory(o))) return false;
      if ((filter === 'in_stock' || filter === 'delivered') && o.status !== filter) return false;
      if (!words.length) return true;
      const h = norm([o.order_no, o.client_name, o.title].filter(Boolean).join(' '));
      return words.every((w) => h.includes(w));
    });
    return sortByDate(out, sort.dir, (o) => o.created_at);
  }, [all, q, filter, sort.dir, atFactory]);

  // the numbers: this month / this year / still open / still owed
  const [now] = useState(() => new Date());
  const stats = useMemo(() => {
    const y = now.getFullYear();
    const m = now.getMonth();
    const month = everything.filter((o) => {
      const d = new Date(o.created_at);
      return d.getFullYear() === y && d.getMonth() === m;
    });
    const year = everything.filter((o) => new Date(o.created_at).getFullYear() === y);
    return {
      monthCount: month.length,
      monthSold: month.reduce((n, o) => n + o.total, 0),
      yearCount: year.length,
      yearSold: year.reduce((n, o) => n + o.total, 0),
      open: everything.filter((o) => o.status !== 'delivered').length,
      owed: everything.reduce((n, o) => n + Math.max(0, o.balance), 0),
    };
  }, [everything, now]);

  // grouped by month
  const sections = useMemo(() => {
    const m = new Map<string, { title: string; data: SoldOrder[]; sold: number }>();
    for (const o of list) {
      const d = new Date(o.created_at);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const s = m.get(key) ?? { title: monthYear(d.getFullYear(), d.getMonth()), data: [], sold: 0 };
      s.data.push(o);
      s.sold += o.total;
      m.set(key, s);
    }
    return [...m.values()];
  }, [list]);

  const title = isOwner ? t('🧾 Order history') : t('🧾 My orders');
  return (
    <>
      <Stack.Screen options={{ title }} />
      <SectionList
        sections={sections}
        keyExtractor={(o) => o.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 6 }}>
            {isOwner ? (
              <>
                <Chips
                  value={branch}
                  onChange={(b) => {
                    setBranchPick(b);
                    setUserPick('');
                  }}
                  options={[{ value: 'all', label: t('All branches') }, ...branches.map((b) => ({ value: b.id, label: t(b.name) }))]}
                />
                {people.length ? (
                  <Chips
                    value={userId}
                    onChange={setUserPick}
                    options={[{ value: 'all', label: t('👥 All employees') }, ...people.map((p) => ({ value: p.id, label: `👤 ${p.full_name}${p.removed_at ? ` (${t('left')})` : ''}` }))]}
                  />
                ) : (
                  <Text style={st.muted}>{t('No employees in this branch yet.')}</Text>
                )}
              </>
            ) : null}
            {who ? (
              <Card>
                <Text style={st.who}>{who}</Text>
                <View style={st.grid}>
                  <Stat label={t('This month')} big={tn(stats.monthCount, '1 order', '{0} orders')} small={money(stats.monthSold)} />
                  <Stat label={t('This year')} big={tn(stats.yearCount, '1 order', '{0} orders')} small={money(stats.yearSold)} />
                </View>
                <View style={[st.grid, { marginTop: 10 }]}>
                  <Stat label={t('Not delivered yet')} big={String(stats.open)} />
                  <Stat label={t('Clients still owe')} big={money(stats.owed)} warn={stats.owed > 0.001} />
                </View>
              </Card>
            ) : null}
            {userId ? (
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={t('🔎 Search: client, order number, product...')}
                placeholderTextColor="#A9A1A0"
                style={st.search}
                autoCorrect={false}
              />
            ) : null}
            {userId ? (
              <View style={{ marginTop: 10 }}>
                <Chips<SoldFilter>
                  leading={
                <>
                  <DayChip day={day} onChange={dayF.setDay} marked={marked} />
                  <SortChip dir={sort.dir} onChange={sort.setDir} />
                </>
              }
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: 'all', label: t('All {0}', [all.length]) },
                    { value: 'pending', label: t('⏳ Pending {0}', [counts.pending]) },
                    { value: 'factory', label: t('🏭 At factory {0}', [counts.factory]) },
                    { value: 'in_stock', label: t('In Stock {0}', [counts.in_stock]) },
                    { value: 'delivered', label: t('Delivered {0}', [counts.delivered]) },
                    { value: 'owed', label: t('💰 Owed {0}', [counts.owed]) },
                  ]}
                />
              </View>
            ) : null}
            {live.error && !live.data ? <Banner tone="warn" text={friendlyError(live.error)} /> : null}
            {userId && !live.data && !live.error ? <Loading /> : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={st.month}>
            <Text style={st.monthName}>{section.title}</Text>
            <Text style={st.monthSub}>
              {tn(section.data.length, '1 order', '{0} orders')} · {money(section.sold)}
            </Text>
          </View>
        )}
        renderItem={({ item: o }) => (
          <Card onPress={() => router.push(`/order/${o.id}`)}>
            <View style={st.top}>
              <Text style={st.no}>{o.order_no ?? '—'}</Text>
              <StatusPill status={o.status} />
            </View>
            <Text style={st.client}>{o.client_name}</Text>
            <Text style={st.title} numberOfLines={1}>
              {o.title}
            </Text>
            <View style={[st.top, { marginTop: 6 }]}>
              <Text style={st.meta}>{when(o.created_at)}</Text>
              <Text style={st.total}>{money(o.total, o.currency)}</Text>
            </View>
            {o.total > 0 ? (
              o.balance > 0.001 ? (
                <Text style={[st.pay, { color: o.status === 'delivered' ? C.danger : '#8A5A00' }]}>{t('💰 Owes {0}', [money(o.balance, o.currency)])}</Text>
              ) : (
                <Text style={[st.pay, { color: '#1E7A43' }]}>{t('✓ Paid')}</Text>
              )
            ) : null}
            {o.status === 'pending' && sentLive.data && o.itemIds.length ? (
              <View style={{ marginTop: 6, flexDirection: 'row' }}>
                {(() => {
                  const s = sentOf(o);
                  return s.sent === 0 ? (
                    <Tag text={t('🏭 Not sent to factory yet')} color={C.white} bg="#B5651D" />
                  ) : s.sent < s.total ? (
                    <Tag text={t('🏭 {0}/{1} sent to factory', [s.sent, s.total])} color="#8A4B12" bg="#FBE7D3" />
                  ) : (
                    <Tag text={t('🏭 At the factory')} color="#5B4A8A" bg="#ECE7F8" />
                  );
                })()}
              </View>
            ) : null}
          </Card>
        )}
        ListEmptyComponent={
          live.data ? <Empty title={q || all.length ? t('Nothing found') : t('No orders yet')} text={q ? undefined : day ? t('No orders made on this day. Tap ✕ on 📅 to see every day, or pick another day.') : all.length ? undefined : t('Every order this person creates shows here, delivered ones too.')} /> : undefined
        }
      />
    </>
  );
}

function Stat({ label, big, small, warn }: { label: string; big: string; small?: string; warn?: boolean }) {
  return (
    <View style={st.stat}>
      <Text style={st.statLabel}>{label}</Text>
      <Text style={[st.statBig, warn && { color: C.danger }]}>{big}</Text>
      {small ? <Text style={st.statSmall}>{small}</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  who: { fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 10 },
  grid: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, backgroundColor: C.sandSoft, borderRadius: R.md, padding: 12 },
  statLabel: { fontSize: 12, color: C.muted, fontWeight: '700' },
  statBig: { fontSize: 19, fontWeight: '900', color: C.ink, marginTop: 4 },
  statSmall: { fontSize: 14, fontWeight: '700', color: C.wine, marginTop: 2 },
  search: { borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, backgroundColor: C.white, color: C.ink },
  month: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 14, marginBottom: 8 },
  monthName: { fontSize: 16, fontWeight: '800', color: C.wine },
  monthSub: { fontSize: 13, color: C.muted, fontWeight: '700' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  no: { fontSize: 16, fontWeight: '800', color: C.wine },
  client: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  title: { fontSize: 14, color: C.muted, marginTop: 2 },
  meta: { fontSize: 12, color: C.muted },
  total: { fontSize: 15, fontWeight: '800', color: C.ink },
  pay: { fontSize: 13, fontWeight: '800', marginTop: 4 },
  muted: { color: C.muted, fontSize: 14 },
});
