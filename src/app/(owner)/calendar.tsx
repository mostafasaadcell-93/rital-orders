// 📅 Calendars (owner, supervisor, employees). First a choice, then one of 2 calendars:
//   🚚 Client calendar  = the client delivery date. Late = date passed, not delivered yet.
//   🏭 Factory calendar = the factory delivery date. Late = date passed, products not all in the stock yet.
// Employees only see their branch (the database decides). No date is ever printed on a PDF.
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { Banner, Card, Chips, Empty, Loading, StatusPill } from '@/components/ui';
import { cachedBranches, fetchDeliveries, localDay, useLive, type CalendarKind } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dayOnly, longDay, monthYear, weekdayShort } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { C, R } from '@/lib/theme';
import { ownerLike, type Order } from '@/lib/types';
import { receivedCount } from '@/lib/worker-actions';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

// 6 weeks, Monday first, covering the whole month
function gridDays(y: number, m: number): string[] {
  const first = new Date(y, m, 1);
  const back = (first.getDay() + 6) % 7; // days since Monday
  const start = new Date(y, m, 1 - back);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return iso(d.getFullYear(), d.getMonth(), d.getDate());
  });
}

export default function Calendars() {
  const router = useRouter();
  const params = useLocalSearchParams<{ branch?: string; kind?: string }>();
  if (params.kind === 'client' || params.kind === 'factory') return <DateCalendar kind={params.kind} branchParam={params.branch} />;
  const open = (kind: CalendarKind) => router.push(`/calendar?kind=${kind}&branch=${params.branch ?? ''}`);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 50 }} contentInsetAdjustmentBehavior="automatic">
      <Stack.Screen options={{ title: t('📅 Calendars') }} />
      <Text style={st.pickHead}>{t('Which calendar?')}</Text>
      <Card onPress={() => open('client')} style={st.pick}>
        <Text style={st.pickIcon}>🚚</Text>
        <View style={{ flex: 1 }}>
          <Text style={st.pickTitle}>{t('Client calendar')}</Text>
          <Text style={st.pickSub}>{t('Orders by client delivery date: when each client gets the order.')}</Text>
        </View>
        <Text style={st.pickArrow}>{'›'}</Text>
      </Card>
      <Card onPress={() => open('factory')} style={st.pick}>
        <Text style={st.pickIcon}>🏭</Text>
        <View style={{ flex: 1 }}>
          <Text style={st.pickTitle}>{t('Factory calendar')}</Text>
          <Text style={st.pickSub}>{t('Orders by factory delivery date: when the factory brings the products to the stock.')}</Text>
        </View>
        <Text style={st.pickArrow}>{'›'}</Text>
      </Card>
    </ScrollView>
  );
}

function DateCalendar({ kind, branchParam }: { kind: CalendarKind; branchParam?: string }) {
  const router = useRouter();
  const { profile } = useAuth();
  const isOwner = ownerLike(profile?.role);
  const factory = kind === 'factory';
  const dateOf = (o: Order) => (factory ? o.factory_date : o.delivery_date) ?? null;
  // client: done = delivered · factory: done = every product is in the stock
  const isDone = (o: Order) => (factory ? o.status !== 'pending' : o.status === 'delivered');
  const today = localDay(new Date());
  const [ym, setYm] = useState(() => ({ y: new Date().getFullYear(), m: new Date().getMonth() }));
  const [selected, setSelected] = useState<string | 'late'>(today);
  const [branchPick, setBranch] = useState<string>(branchParam || '');
  // owner / supervisor: always one branch (no "All"); employees only get their own branch anyway
  const [ownerBranches] = useState(() => (isOwner ? cachedBranches() : []));
  const branch = isOwner ? (ownerBranches.some((b) => b.id === branchPick) ? branchPick : (ownerBranches[0]?.id ?? '')) : '';

  const days = useMemo(() => gridDays(ym.y, ym.m), [ym]);
  const live = useLive(() => fetchDeliveries(kind, days[0], days[41]), [kind, days[0]], `cal-${kind}-${days[0]}`);

  const inBranch = (o: Order) => !branch || o.branch_id === branch;
  const isLate = (o: Order) => { const d = dateOf(o); return !!d && d < today && !isDone(o); };
  const byDay = useMemo(() => {
    const m = new Map<string, Order[]>();
    for (const o of live.data?.inRange ?? []) {
      const d = factory ? o.factory_date : o.delivery_date;
      if (!d || !(!branch || o.branch_id === branch)) continue;
      m.set(d, [...(m.get(d) ?? []), o]);
    }
    return m;
  }, [live.data, branch, factory]);
  const late = (live.data?.late ?? []).filter(inBranch);
  const monthCount = days.filter((d) => d.startsWith(`${ym.y}-${pad(ym.m + 1)}`)).reduce((n, d) => n + (byDay.get(d)?.length ?? 0), 0);

  const list = selected === 'late' ? late : (byDay.get(selected) ?? []);
  const move = (k: number) => setYm(({ y, m }) => ({ y: m + k < 0 ? y - 1 : m + k > 11 ? y + 1 : y, m: (m + k + 12) % 12 }));
  const goToday = () => {
    setYm({ y: new Date().getFullYear(), m: new Date().getMonth() });
    setSelected(today);
  };

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 50 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}>
      <Stack.Screen options={{ title: factory ? t('🏭 Factory calendar') : t('🚚 Client calendar') }} />
      {live.error && !live.data ? <Banner tone="warn" text={t('No internet. Pull down to try again.')} /> : null}

      {late.length ? (
        <Pressable onPress={() => setSelected('late')} style={[st.late, selected === 'late' && st.lateOn]}>
          <Text style={st.lateText}>
            {factory
              ? tn(late.length, '⚠️ 1 order is late from the factory: its date passed and not all products are in the stock', '⚠️ {0} orders are late from the factory: their date passed and not all products are in the stock')
              : tn(late.length, '⚠️ 1 order is late: its delivery date passed and it is not delivered', '⚠️ {0} orders are late: their delivery date passed and they are not delivered')}
          </Text>
          <Text style={st.lateLink}>{t('Show')}</Text>
        </Pressable>
      ) : null}

      {isOwner ? (
        <Chips
          value={branch}
          onChange={setBranch}
          options={ownerBranches.map((b) => ({ value: b.id, label: t(b.name) }))}
        />
      ) : null}

      <Card style={{ paddingHorizontal: 10 }}>
        <View style={st.monthRow}>
          <Pressable onPress={() => move(-1)} hitSlop={12} style={st.arrow}>
            <Text style={st.arrowTxt}>{'‹'}</Text>
          </Pressable>
          <View style={{ alignItems: 'center' }}>
            <Text style={st.month}>{monthYear(ym.y, ym.m)}</Text>
            <Text style={st.monthSub}>{factory ? tn(monthCount, '1 order from the factories this month', '{0} orders from the factories this month') : tn(monthCount, '1 delivery this month', '{0} deliveries this month')}</Text>
          </View>
          <Pressable onPress={() => move(1)} hitSlop={12} style={st.arrow}>
            <Text style={st.arrowTxt}>{'›'}</Text>
          </Pressable>
        </View>
        <View style={st.week}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <Text key={d} style={st.wd}>
              {weekdayShort(d)}
            </Text>
          ))}
        </View>
        <View style={st.grid}>
          {days.map((d) => {
            const orders = byDay.get(d) ?? [];
            const inMonth = d.slice(5, 7) === pad(ym.m + 1);
            const anyLate = orders.some(isLate);
            const allDone = orders.length > 0 && orders.every(isDone);
            const on = d === selected;
            return (
              <Pressable key={d} onPress={() => setSelected(d)} style={st.cellWrap} accessibilityLabel={`${dayOnly(d)}: ${orders.length}`}>
                <View style={[st.cell, d === today && st.today, on && st.selected]}>
                  <Text style={[st.dayNo, !inMonth && st.faded, on && { color: C.white }]}>{Number(d.slice(8))}</Text>
                  {orders.length ? (
                    <View style={[st.count, anyLate ? st.countLate : allDone ? st.countDone : st.countOpen, on && st.countOnSel]}>
                      <Text style={[st.countTxt, anyLate ? { color: C.white } : allDone ? { color: '#1E7A43' } : { color: '#8A5A00' }]}>{orders.length}</Text>
                    </View>
                  ) : (
                    <View style={{ height: 18 }} />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
        <View style={st.legendRow}>
          <Legend style={st.countOpen} text={factory ? t('Waiting') : t('To deliver')} />
          <Legend style={st.countDone} text={factory ? t('In stock') : t('Delivered')} />
          <Legend style={st.countLate} text={t('Late')} />
          <Pressable onPress={goToday} hitSlop={8}>
            <Text style={st.todayBtn}>{t('Today')}</Text>
          </Pressable>
        </View>
      </Card>

      <Text style={st.dayHead}>
        {selected === 'late' ? t('⚠️ Late orders') : longDay(selected)}
        <Text style={st.dayHeadN}>{'  ·  ' + tn(list.length, '1 order', '{0} orders')}</Text>
      </Text>
      {!live.data && !live.error ? <Loading /> : null}
      {live.data && !list.length ? (
        <Empty
          title={factory ? t('Nothing from the factories this day') : t('Nothing to deliver this day')}
          text={factory ? t('Orders show here on the factory delivery date chosen when creating them.') : t('Orders show here on the client delivery date chosen when creating them.')}
        />
      ) : null}
      {list.map((o) => (
        <DeliveryCard key={o.id} o={o} late={isLate(o)} due={selected === 'late' ? dateOf(o) : null} onPress={() => router.push(`/order/${o.id}`)} />
      ))}
    </ScrollView>
  );
}

function Legend({ style, text }: { style: object; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={[{ width: 10, height: 10, borderRadius: 5 }, style]} />
      <Text style={st.legend}>{text}</Text>
    </View>
  );
}

function DeliveryCard({ o, late, due, onPress }: { o: Order; late: boolean; due: string | null; onPress: () => void }) {
  const rc = receivedCount(o);
  return (
    <Card onPress={onPress} style={late ? { borderColor: '#F2C3BC', borderWidth: 1.5 } : undefined}>
      <View style={st.top}>
        <Text style={st.no}>{o.order_no}</Text>
        <StatusPill status={o.status} />
      </View>
      <Text style={st.client}>👤 {o.client_name}</Text>
      <Text style={st.title} numberOfLines={2}>
        {o.title}
      </Text>
      <View style={[st.top, { justifyContent: 'flex-start', gap: 6, marginTop: 6, flexWrap: 'wrap' }]}>
        <BranchTag id={o.branch_id} name={o.branch?.name} />
        {o.driver ? <Text style={st.meta}>{t('🚚 Driver: {0}', [o.driver.name])}</Text> : <Text style={[st.meta, { color: C.danger }]}>{t('🚚 No driver yet')}</Text>}
      </View>
      {due ? <Text style={[st.meta, { color: C.danger, marginTop: 6 }]}>{t('Was due {0}', [dayOnly(due)])}</Text> : null}
      {o.status !== 'delivered' ? <ReceivedProgress {...rc} compact /> : null}
    </Card>
  );
}

const st = StyleSheet.create({
  pickHead: { fontSize: 17, fontWeight: '800', color: C.ink, marginBottom: 12 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 20 },
  pickIcon: { fontSize: 34 },
  pickTitle: { fontSize: 18, fontWeight: '800', color: C.ink },
  pickSub: { fontSize: 13, color: C.muted, marginTop: 4, lineHeight: 18 },
  pickArrow: { fontSize: 28, color: C.wine, fontWeight: '700' },
  late: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FBECEA', borderRadius: R.lg, padding: 12, marginBottom: 12, borderWidth: 1.5, borderColor: '#FBECEA' },
  lateOn: { borderColor: C.danger },
  lateText: { flex: 1, color: C.danger, fontWeight: '700', fontSize: 14, lineHeight: 19 },
  lateLink: { color: C.danger, fontWeight: '800', fontSize: 14 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingHorizontal: 4 },
  arrow: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.stone, alignItems: 'center', justifyContent: 'center' },
  arrowTxt: { fontSize: 26, color: C.wine, fontWeight: '700', marginTop: -3 },
  month: { fontSize: 19, fontWeight: '800', color: C.ink },
  monthSub: { fontSize: 12, color: C.muted, marginTop: 2 },
  week: { flexDirection: 'row', marginBottom: 4 },
  wd: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 12, fontWeight: '700', color: C.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cellWrap: { width: `${100 / 7}%`, padding: 2 },
  cell: { alignItems: 'center', paddingVertical: 6, borderRadius: 12, borderWidth: 1.5, borderColor: 'transparent' },
  today: { borderColor: C.wine },
  selected: { backgroundColor: C.wine, borderColor: C.wine },
  dayNo: { fontSize: 15, fontWeight: '700', color: C.ink },
  faded: { color: '#C9C1BF' },
  count: { minWidth: 22, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', marginTop: 3 },
  countOpen: { backgroundColor: '#FDF1D8' },
  countDone: { backgroundColor: '#E2F4E9' },
  countLate: { backgroundColor: C.danger },
  countOnSel: { borderWidth: 1, borderColor: C.white },
  countTxt: { fontSize: 11, fontWeight: '800' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, paddingHorizontal: 4, flexWrap: 'wrap' },
  legend: { fontSize: 12, color: C.muted },
  todayBtn: { color: C.wine, fontWeight: '800', fontSize: 14 },
  dayHead: { fontSize: 17, fontWeight: '800', color: C.ink, marginTop: 6, marginBottom: 10 },
  dayHeadN: { fontSize: 14, fontWeight: '600', color: C.muted },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  no: { fontSize: 16, fontWeight: '800', color: C.wine },
  client: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  title: { fontSize: 14, color: C.muted, marginTop: 2 },
  meta: { fontSize: 13, color: C.muted, fontWeight: '600' },
});
