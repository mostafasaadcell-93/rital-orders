// 💰 The accountant's screen (look only): totals, payment methods, every payment with ✓ reviewed,
// who still owes, and Excel export. All 3 branches.
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LangToggle } from '@/components/Lang';
import { BranchTag } from '@/components/order-bits';
import { Banner, Btn, Card, Chips, Empty, Field, Loading, StatusPill } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { ask, say } from '@/lib/dialog';
import { dayOnly, money, when } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { fetchMoneyBook, ordersCsv, paymentsCsv, saveCsv, setReviewed, type BookOrder, type BookRow } from '@/lib/money-book';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import { AccountantTabs } from '@/components/AccountantTabs';

type Period = 'today' | 'week' | 'month' | 'last' | 'all' | 'custom';
type Tab = 'summary' | 'payments' | 'owed';
type Review = 'all' | 'todo' | 'done';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// [from, to) as local dates
function range(p: Period, from: string, to: string): { from: Date | null; to: Date | null } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (p === 'today') return { from: start, to: null };
  if (p === 'week') {
    const s = new Date(start);
    s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); // Monday
    return { from: s, to: null };
  }
  if (p === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: null };
  if (p === 'last') return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) };
  if (p === 'custom') {
    const f = /^\d{4}-\d{2}-\d{2}$/.test(from) ? new Date(`${from}T00:00:00`) : null;
    const tt = /^\d{4}-\d{2}-\d{2}$/.test(to) ? new Date(`${to}T00:00:00`) : null;
    if (tt) tt.setDate(tt.getDate() + 1); // "to" day included
    return { from: f, to: tt };
  }
  return { from: null, to: null };
}
const inRange = (iso: string, r: { from: Date | null; to: Date | null }) => {
  const d = new Date(iso);
  return (!r.from || d >= r.from) && (!r.to || d < r.to);
};

export default function Money() {
  const { profile, signOut } = useAuth();
  const [book, setBook] = useState<{ orders: BookOrder[]; rows: BookRow[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [period, setPeriod] = useState<Period>('month');
  const [from, setFrom] = useState(ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [to, setTo] = useState(ymd(new Date()));
  const [branch, setBranch] = useState('all');
  const [tab, setTab] = useState<Tab>('summary');
  const [review, setReview] = useState<Review>('todo');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setBook(await fetchMoneyBook());
      setErr(null);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const r = useMemo(() => range(period, from, to), [period, from, to]);
  const branches = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of book?.orders ?? []) m.set(o.branch_id, o.branchName);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [book]);

  const v = useMemo(() => {
    const okBranch = (b: string) => branch === 'all' || b === branch;
    const orders = (book?.orders ?? []).filter((o) => okBranch(o.branch_id));
    const rows = (book?.rows ?? []).filter((x) => okBranch(x.order.branch_id) && inRange(x.at, r));
    const sold = orders.filter((o) => inRange(o.created_at, r));
    const owed = orders.filter((o) => o.balance > 0.009).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const methods = new Map<string, { sum: number; n: number }>();
    for (const x of rows) {
      const k = x.method || t('Not set');
      const m = methods.get(k) ?? { sum: 0, n: 0 };
      methods.set(k, { sum: m.sum + x.amount, n: m.n + 1 });
    }
    const perBranch = branches.map(([id, name]) => ({
      id,
      name,
      sales: sold.filter((o) => o.branch_id === id).reduce((s, o) => s + o.total, 0),
      collected: rows.filter((x) => x.order.branch_id === id).reduce((s, x) => s + x.amount, 0),
    }));
    return {
      rows,
      sold,
      owed,
      sales: sold.reduce((s, o) => s + o.total, 0),
      collected: rows.reduce((s, x) => s + x.amount, 0),
      owedTotal: owed.reduce((s, o) => s + o.balance, 0),
      methods: [...methods.entries()].sort((a, b) => b[1].sum - a[1].sum),
      perBranch,
      reviewed: rows.filter((x) => x.reviewedAt).length,
    };
  }, [book, branch, r, branches]);

  const shownRows = v.rows.filter((x) => (review === 'all' ? true : review === 'todo' ? !x.reviewedAt : !!x.reviewedAt));

  async function tick(x: BookRow) {
    const on = !x.reviewedAt;
    if (!on && !(await ask(t('Remove the ✓?'), t('This payment will show as not reviewed again.'), t('Remove'), true))) return;
    setBusy(x.key);
    try {
      await setReviewed(x, on);
      await load();
    } catch (e) {
      say(t('Could not save'), friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function exportCsv(which: 'payments' | 'orders') {
    const stamp = ymd(new Date());
    try {
      if (which === 'payments') await saveCsv(`Rital payments ${stamp}.csv`, paymentsCsv(v.rows));
      else await saveCsv(`Rital orders ${stamp}.csv`, ordersCsv((book?.orders ?? []).filter((o) => branch === 'all' || o.branch_id === branch)));
    } catch (e) {
      say(t('Could not make the file'), friendlyError(e));
    }
  }

  const periodLabel =
    period === 'all'
      ? t('All time')
      : period === 'custom'
        ? t('{0} → {1}', [dayOnly(from), dayOnly(to)])
        : { today: t('Today'), week: t('This week'), month: t('This month'), last: t('Last month') }[period];

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={C.wine}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }>
      <Stack.Screen
        options={{
          title: t('💰 Money'),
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
      <AccountantTabs active="money" />
      <Text style={st.hello}>{t('Hi {0} 🧮', [profile?.full_name?.split(' ')[0] ?? ''])}</Text>
      <Text style={st.sub}>{t('Look only: you see the money of all branches and tick ✓ what you checked.')}</Text>

      <Chips
        value={period}
        onChange={setPeriod}
        options={[
          { value: 'today', label: t('Today') },
          { value: 'week', label: t('This week') },
          { value: 'month', label: t('This month') },
          { value: 'last', label: t('Last month') },
          { value: 'all', label: t('All time') },
          { value: 'custom', label: t('📅 Dates') },
        ]}
      />
      {period === 'custom' ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field label={t('From')} value={from} onChangeText={setFrom} placeholder="2026-12-01" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={t('To')} value={to} onChangeText={setTo} placeholder="2026-12-31" />
          </View>
        </View>
      ) : null}
      <Chips value={branch} onChange={setBranch} options={[{ value: 'all', label: t('All branches') }, ...branches.map(([id, name]) => ({ value: id, label: t(name) }))]} />
      <View style={{ height: 4 }} />
      <Chips
        value={tab}
        onChange={setTab}
        options={[
          { value: 'summary', label: t('📊 Summary') },
          { value: 'payments', label: t('🧾 Payments {0}', [v.rows.length - v.reviewed ? `(${v.rows.length - v.reviewed} ⏳)` : '✓']) },
          { value: 'owed', label: t('💰 Who owes ({0})', [v.owed.length]) },
        ]}
      />

      {err ? <Banner tone="error" text={err} /> : null}
      {!book && !err ? <Loading /> : null}

      {book && tab === 'summary' ? (
        <>
          <Text style={st.period}>{periodLabel}</Text>
          <View style={st.big3}>
            <Card style={st.bigCard}>
              <Text style={st.bigLabel}>{t('Sales')}</Text>
              <Text style={st.bigNum}>{money(v.sales)}</Text>
              <Text style={st.bigHint}>{tn(v.sold.length, '1 new order', '{0} new orders')}</Text>
            </Card>
            <Card style={st.bigCard}>
              <Text style={st.bigLabel}>{t('Collected')}</Text>
              <Text style={[st.bigNum, { color: GREEN }]}>{money(v.collected)}</Text>
              <Text style={st.bigHint}>{tn(v.rows.length, '1 payment', '{0} payments')}</Text>
            </Card>
          </View>
          <Card style={{ backgroundColor: '#FFF4F2', borderColor: '#F2C3BC' }}>
            <Text style={st.bigLabel}>{t('Still owed (all time)')}</Text>
            <Text style={[st.bigNum, { color: C.danger }]}>{money(v.owedTotal)}</Text>
            <Text style={st.bigHint}>{tn(v.owed.length, '1 order not fully paid', '{0} orders not fully paid')}</Text>
          </Card>

          <Card>
            <Text style={st.cardTitle}>{t('💵 By payment method')}</Text>
            {!v.methods.length ? <Text style={st.muted}>{t('No payments in this period.')}</Text> : null}
            {v.methods.map(([m, x]) => (
              <View key={m} style={st.line}>
                <Text style={st.lineK}>
                  {t(m)} <Text style={st.muted}>· {x.n}</Text>
                </Text>
                <Text style={st.lineV}>{money(x.sum)}</Text>
              </View>
            ))}
          </Card>

          {branch === 'all' ? (
            <Card>
              <Text style={st.cardTitle}>{t('🏬 By branch')}</Text>
              {v.perBranch.map((b) => (
                <View key={b.id} style={st.line}>
                  <Text style={st.lineK}>{t(b.name)}</Text>
                  <Text style={st.lineSmall}>
                    {t('Sales {0} · In {1}', [money(b.sales), money(b.collected)])}
                  </Text>
                </View>
              ))}
            </Card>
          ) : null}

          <Card>
            <Text style={st.cardTitle}>{t('✓ Review progress')}</Text>
            <Text style={st.lineK}>{t('{0} of {1} payments checked', [v.reviewed, v.rows.length])}</Text>
            <View style={st.bar}>
              <View style={[st.barFill, { width: `${v.rows.length ? Math.round((v.reviewed / v.rows.length) * 100) : 0}%` }]} />
            </View>
            {v.rows.length - v.reviewed > 0 ? (
              <Btn
                title={t('Check the {0} waiting', [v.rows.length - v.reviewed])}
                kind="soft"
                style={{ marginTop: 12 }}
                onPress={() => {
                  setReview('todo');
                  setTab('payments');
                }}
              />
            ) : null}
          </Card>
        </>
      ) : null}

      {book && tab === 'payments' ? (
        <>
          <Chips
            value={review}
            onChange={setReview}
            options={[
              { value: 'todo', label: t('⏳ Not checked ({0})', [v.rows.length - v.reviewed]) },
              { value: 'done', label: t('✓ Checked ({0})', [v.reviewed]) },
              { value: 'all', label: t('All ({0})', [v.rows.length]) },
            ]}
          />
          {!shownRows.length ? <Empty title={review === 'todo' ? t('Everything is checked 🎉') : t('Nothing here')} text={periodLabel} /> : null}
          {shownRows.map((x) => (
            <Card key={x.key} style={x.reviewedAt ? { borderColor: '#9FD8B3', backgroundColor: '#F4FBF6' } : undefined}>
              <View style={st.top}>
                <View style={{ flex: 1 }}>
                  <Text style={st.no}>
                    {x.order.order_no} · <Text style={st.client}>{x.order.client_name}</Text>
                  </Text>
                  <Text style={st.muted}>
                    {when(x.at)} · {x.kind === 'deposit' ? t('Deposit') : t('Payment')} · {x.method ? t(x.method) : t('Not set')}
                  </Text>
                  <Text style={st.muted}>{t('Recorded by {0}', [x.by ?? '—'])}</Text>
                  {x.note ? <Text style={st.note}>“{x.note}”</Text> : null}
                </View>
                <Text style={st.amount}>{money(x.amount)}</Text>
              </View>
              <View style={[st.top, { marginTop: 10 }]}>
                <BranchTag id={x.order.branch_id} name={x.order.branchName} />
                <Pressable onPress={() => tick(x)} disabled={busy === x.key} style={[st.tick, x.reviewedAt ? st.tickOn : null]} hitSlop={6}>
                  <Text style={[st.tickTxt, x.reviewedAt ? { color: C.white } : null]}>
                    {busy === x.key ? '…' : x.reviewedAt ? t('✓ Checked') : t('☐ Mark checked')}
                  </Text>
                </Pressable>
              </View>
              {x.reviewedAt ? <Text style={[st.muted, { marginTop: 6 }]}>{t('Checked by {0} · {1}', [x.reviewer ?? '—', when(x.reviewedAt)])}</Text> : null}
            </Card>
          ))}
          {v.rows.length ? <Btn title={t('📥 Excel: these payments')} kind="ghost" style={{ marginTop: 6 }} onPress={() => exportCsv('payments')} /> : null}
        </>
      ) : null}

      {book && tab === 'owed' ? (
        <>
          <Card style={{ backgroundColor: '#FFF4F2', borderColor: '#F2C3BC' }}>
            <Text style={st.bigLabel}>{t('Total still owed')}</Text>
            <Text style={[st.bigNum, { color: C.danger }]}>{money(v.owedTotal)}</Text>
            <Text style={st.bigHint}>{t('Oldest first. All time, not only this period.')}</Text>
          </Card>
          {!v.owed.length ? <Empty title={t('Nobody owes anything 🎉')} /> : null}
          {v.owed.map((o) => (
            <Card key={o.id}>
              <View style={st.top}>
                <Text style={st.no}>
                  {o.order_no} · <Text style={st.client}>{o.client_name}</Text>
                </Text>
                <StatusPill status={o.status} />
              </View>
              <Text style={st.muted} numberOfLines={1}>
                {o.title}
              </Text>
              <View style={[st.top, { marginTop: 10 }]}>
                <BranchTag id={o.branch_id} name={o.branchName} />
                <Text style={st.muted}>{when(o.created_at)}</Text>
              </View>
              <View style={[st.line, { marginTop: 8 }]}>
                <Text style={st.lineSmall}>{t('Total {0} · Paid {1}', [money(o.total), money(o.paid)])}</Text>
                <Text style={[st.lineV, { color: C.danger }]}>{t('Owes {0}', [money(o.balance)])}</Text>
              </View>
            </Card>
          ))}
        </>
      ) : null}

      {book ? <Btn title={t('📥 Excel: all orders & balances')} kind="ghost" style={{ marginTop: 10 }} onPress={() => exportCsv('orders')} /> : null}
    </ScrollView>
  );
}

const GREEN = '#1E7A43';
const st = StyleSheet.create({
  hello: { fontSize: 24, fontWeight: '800', color: C.ink },
  sub: { fontSize: 14, color: C.muted, marginTop: 4, marginBottom: 14, lineHeight: 20 },
  period: { fontSize: 13, fontWeight: '800', color: C.wine, letterSpacing: 1, textTransform: 'uppercase', marginTop: 8, marginBottom: 10 },
  big3: { flexDirection: 'row', gap: 10 },
  bigCard: { flex: 1 },
  bigLabel: { fontSize: 13, color: C.muted, fontWeight: '700' },
  bigNum: { fontSize: 24, fontWeight: '900', color: C.ink, marginTop: 4 },
  bigHint: { fontSize: 12, color: C.muted, marginTop: 4 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: C.ink, marginBottom: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 7, gap: 10 },
  lineK: { fontSize: 15, color: C.ink, fontWeight: '600' },
  lineV: { fontSize: 16, color: C.ink, fontWeight: '800' },
  lineSmall: { fontSize: 13, color: C.muted, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  muted: { fontSize: 13, color: C.muted, marginTop: 2 },
  bar: { height: 8, borderRadius: 4, backgroundColor: C.stone, marginTop: 8, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4, backgroundColor: '#2E9E5B' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  no: { fontSize: 15, fontWeight: '800', color: C.wine },
  client: { color: C.ink },
  note: { fontSize: 14, color: C.ink, marginTop: 4 },
  amount: { fontSize: 20, fontWeight: '900', color: C.ink },
  tick: { borderWidth: 1.5, borderColor: '#2E9E5B', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  tickOn: { backgroundColor: '#2E9E5B' },
  tickTxt: { color: GREEN, fontWeight: '800', fontSize: 14 },
});
