// 📅 Delivery calendar (owner, supervisor, employees): which orders go out on which day.
// Employees only see their branch (the database decides). Late = the date passed, not delivered yet.
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { Banner, Card, Chips, Empty, Loading, StatusPill } from '@/components/ui';
import { cachedBranches, fetchDeliveries, localDay, useLive } from '@/lib/api';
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

export default function DeliveryCalendar() {
  const router = useRouter();
  const { profile } = useAuth();
  const isOwner = ownerLike(profile?.role);
  const params = useLocalSearchParams<{ branch?: string }>();
  const today = localDay(new Date());
  const [ym, setYm] = useState(() => ({ y: new Date().getFullYear(), m: new Date().getMonth() }));
  const [selected, setSelected] = useState<string | 'late'>(today);
  const [branch, setBranch] = useState<string>(isOwner ? params.branch || 'all' : 'all');

  const days = useMemo(() => gridDays(ym.y, ym.m), [ym]);
  const live = useLive(() => fetchDeliveries(days[0], days[41]), [days[0]], `cal-${days[0]}`);

  const inBranch = (o: Order) => branch === 'all' || o.branch_id === branch;
  const isLate = (o: Order) => !!o.delivery_date && o.delivery_date < today && o.status !== 'delivered';
  const byDay = useMemo(() => {
    const m = new Map<string, Order[]>();
    for (const o of live.data?.inRange ?? []) {
      if (!o.delivery_date || !(branch === 'all' || o.branch_id === branch)) continue;
      m.set(o.delivery_date, [...(m.get(o.delivery_date) ?? []), o]);
    }
    return m;
  }, [live.data, branch]);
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
      <Stack.Screen options={{ title: t('📅 Deliveries') }} />
      {live.error && !live.data ? <Banner tone="warn" text={t('No internet. Pull down to try again.')} /> : null}

      {late.length ? (
        <Pressable onPress={() => setSelected('late')} style={[st.late, selected === 'late' && st.lateOn]}>
          <Text style={st.lateText}>{tn(late.length, '⚠️ 1 order is late: its delivery date passed and it is not delivered', '⚠️ {0} orders are late: their delivery date passed and they are not delivered')}</Text>
          <Text style={st.lateLink}>{t('Show')}</Text>
        </Pressable>
      ) : null}

      {isOwner ? (
        <Chips
          value={branch}
          onChange={setBranch}
          options={[{ value: 'all', label: t('All branches') }, ...cachedBranches().map((b) => ({ value: b.id, label: t(b.name) }))]}
        />
      ) : null}

      <Card style={{ paddingHorizontal: 10 }}>
        <View style={st.monthRow}>
          <Pressable onPress={() => move(-1)} hitSlop={12} style={st.arrow}>
            <Text style={st.arrowTxt}>{'‹'}</Text>
          </Pressable>
          <View style={{ alignItems: 'center' }}>
            <Text style={st.month}>{monthYear(ym.y, ym.m)}</Text>
            <Text style={st.monthSub}>{tn(monthCount, '1 delivery this month', '{0} deliveries this month')}</Text>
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
            const allDone = orders.length > 0 && orders.every((o) => o.status === 'delivered');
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
          <Legend style={st.countOpen} text={t('To deliver')} />
          <Legend style={st.countDone} text={t('Delivered')} />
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
        <Empty title={t('Nothing to deliver this day')} text={t('Orders show here on the delivery date chosen when creating them.')} />
      ) : null}
      {list.map((o) => (
        <DeliveryCard key={o.id} o={o} late={isLate(o)} showDate={selected === 'late'} onPress={() => router.push(`/order/${o.id}`)} />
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

function DeliveryCard({ o, late, showDate, onPress }: { o: Order; late: boolean; showDate: boolean; onPress: () => void }) {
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
      {showDate && o.delivery_date ? <Text style={[st.meta, { color: C.danger, marginTop: 6 }]}>{t('Was due {0}', [dayOnly(o.delivery_date)])}</Text> : null}
      {o.status !== 'delivered' ? <ReceivedProgress {...rc} compact /> : null}
    </Card>
  );
}

const st = StyleSheet.create({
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
