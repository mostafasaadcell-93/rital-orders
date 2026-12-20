import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FactoryPdfModal } from '@/components/FactoryPdfModal';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { TrackedItems } from '@/components/TrackedItems';
import { Banner, Btn, Card, Empty, Loading, Section, StatusPill } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { computeMoney, deleteOrder, deletePayment, fetchEvents, fetchOrder, fetchPayments, fetchPrivate, ownerSetStatus, useLive } from '@/lib/api';
import { dayOnly, money, totals, when } from '@/lib/format';
import { discardFromOutbox, useOutbox } from '@/lib/outbox';
import { shareOrderPdf } from '@/lib/pdf';
import { friendlyError } from '@/lib/supabase';
import { C, R, STATUS } from '@/lib/theme';
import type { Order, OrderEvent, OrderStatus } from '@/lib/types';
import { ask, say } from '@/lib/dialog';
import { titleFromItems } from '@/lib/drafts';
import { eventText } from '@/lib/event-text';
import { receivedCount } from '@/lib/worker-actions';
import { t, tn } from '@/lib/i18n';
import { DriverLine } from '@/components/DriverPicker';
import { DriverReports } from '@/components/DriverReport';
import { AccessRequests, EditAccessCard, useEditState } from '@/components/EditAccess';
import { BranchMove } from '@/components/BranchMove';
import { waNumber } from '@/lib/phone';
import { ownerLike } from '@/lib/types';

const confirm = ask;

export default function OwnerOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { profile: me } = useAuth();
  const isOwner = ownerLike(me?.role); // employees can't delete
  const waitingJob = useOutbox().find((j) => j.draft.id === id);

  const load = useCallback(async () => {
    const [order, priv, events, payments] = await Promise.all([fetchOrder(id), fetchPrivate(id), fetchEvents(id), fetchPayments(id)]);
    return { order, priv, events, payments };
  }, [id]);
  const live = useLive(load, [id], `order-${id}`);
  const edit = useEditState(id); // employees: own orders only, 30 minutes, money locked (owner: everything)
  const [busy, setBusy] = useState<string | null>(null);
  const [factoryOpen, setFactoryOpen] = useState(false);
  const reload = live.reload;
  const stillWaiting = !!waitingJob;

  // when a just-saved order finishes uploading, show it
  useEffect(() => {
    if (!stillWaiting) void reload();
  }, [stillWaiting, reload]);
  // coming back from "Record payment"
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const order = live.data?.order ?? null;
  const priv = live.data?.priv ?? null;
  const events = live.data?.events ?? [];
  const payments = live.data?.payments ?? [];

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
      await live.reload();
    } catch (e) {
      say(t('Could not do that'), friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  if (waitingJob && !order) {
    const d = waitingJob.draft;
    return (
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Banner tone="warn" text={t('⏳ Saved on this phone. It uploads by itself as soon as there is internet, then workers can see it.')} />
        <Card>
          <Text style={st.client}>{d.client_name}</Text>
          <Text style={st.title}>{titleFromItems(d.items)}</Text>
          <Text style={st.muted}>{tn(d.items.length, '1 item', '{0} items')}</Text>
        </Card>
        {waitingJob.lastError ? <Text style={[st.muted, { marginBottom: 12 }]}>{t('Last try: {0}', [friendlyError({ message: waitingJob.lastError })])}</Text> : null}
        <View style={{ gap: 10 }}>
          <Btn title={t('Edit')} kind="ghost" onPress={() => router.push(`/order/edit/${id}`)} />
          <Btn
            title={t('Discard this order')}
            kind="danger"
            onPress={async () => {
              if (await confirm(t('Discard order?'), t('It was never uploaded. This cannot be undone.'), t('Discard'), true)) {
                discardFromOutbox(id);
                router.back();
              }
            }}
          />
        </View>
      </ScrollView>
    );
  }

  if (!live.data) return live.error ? <Banner tone="error" text={friendlyError(live.error)} /> : <Loading />;
  if (!order) return <Empty title={t('Order not found')} text={t('It may have been deleted.')} />;

  const cur = priv?.currency ?? 'USD';
  const tot = totals(order.items ?? [], priv, priv?.discount ?? 0, priv?.delivery_fee ?? 0, priv?.deposit ?? 0);
  const m = computeMoney(order, priv, payments);
  const fullyPaid = m.total > 0 && m.balance <= 0;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}>
      <Stack.Screen options={{ title: order.order_no ?? t('Order') }} />

      <LiveStatus order={order} />
      <AccessRequests orderId={order.id} />
      <EditAccessCard edit={edit} />
      <Card>
        <DriverLine order={order} onChanged={reload} />
        <DriverReports orderId={order.id} />
      </Card>
      <TeamNotes events={events} />

      <View style={[st.actions, { marginBottom: 10 }]}>
        <Btn title={t('📄 PDF client')} style={{ flex: 1 }} busy={busy === 'pdf'} onPress={() => run('pdf', () => shareOrderPdf(order, priv, payments))} />
        <Btn title={t('🏭 PDF factory')} kind="soft" style={{ flex: 1 }} onPress={() => setFactoryOpen(true)} />
      </View>
      {edit.level !== 'none' ? (
        <View style={st.actions}>
          <Btn title={t('✏️ Edit order')} kind="ghost" style={{ flex: 1 }} onPress={() => router.push(`/order/edit/${order.id}`)} />
        </View>
      ) : null}
      <View style={{ marginBottom: 12 }}>
        <BranchMove
          order={order}
          owner={isOwner}
          employee={me?.role === 'employee' && me.branch_id === order.branch_id}
          onMoved={() => void live.reload()}
        />
      </View>
      {factoryOpen ? (
        <FactoryPdfModal visible order={order} priv={priv} payments={payments} onClose={() => setFactoryOpen(false)} onSent={() => void live.reload()} />
      ) : null}

      <Section title={t('Client')}>
        <Card>
          <Text style={st.client}>{order.client_name}</Text>
          {priv?.client_address ? <Text style={st.line}>📍 {priv.client_address}</Text> : null}
          {[priv?.client_phone, priv?.client_phone2].filter((n): n is string => !!n).map((n, k) => (
            <View key={k} style={{ marginTop: 10 }}>
              <Text style={st.line}>📞 {n}{priv?.client_phone2 ? `  (${t('Phone {0}', [k + 1])})` : ''}</Text>
              <View style={[st.actions, { marginTop: 6, marginBottom: 0 }]}>
                <Btn title={t('Call')} kind="soft" style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${n}`)} />
                <Btn title={t('WhatsApp')} kind="soft" style={{ flex: 1 }} onPress={() => Linking.openURL(`https://wa.me/${waNumber(n)}`)} />
              </View>
            </View>
          ))}
        </Card>
      </Section>

      <Section title={t('Order')}>
        <Card>
          <BranchTag id={order.branch_id} name={order.branch?.name} />
          <Text style={[st.title, { marginTop: 8 }]}>{order.title}</Text>
          {order.delivery_date ? <Text style={st.line}>{t('🚚 Client delivery: {0}', [dayOnly(order.delivery_date)])}</Text> : null}
          {order.factory_date ? <Text style={st.line}>{t('🏭 Factory delivery: {0}', [dayOnly(order.factory_date)])}</Text> : null}
          {order.notes ? <Text style={st.line}>📝 {order.notes}</Text> : null}
          {priv?.owner_notes ? <Text style={[st.line, { color: C.wine }]}>🔒 {priv.owner_notes}</Text> : null}
        </Card>
      </Section>

      <Section title={t('Items ({0})', [order.items?.length ?? 0])}>
        <TrackedItems items={order.items ?? []} status={order.status} mode="manager" onChanged={reload} />
      </Section>

      <Section title={t('🔒 Payment')}>
        <Card>
          <Row k={t('Total price (all products)')} v={money(tot.subtotal, cur)} />
          {priv?.discount ? <Row k={t('Discount')} v={'-' + money(priv.discount, cur)} /> : null}
          {priv?.delivery_fee ? <Row k={t('Delivery')} v={money(priv.delivery_fee, cur)} /> : null}
          <Row k={t('Total')} v={money(tot.total, cur)} strong />
          <Row
            k={
              t('Deposit{0}', [priv?.payment_method ? ` (${t(priv.payment_method)})` : '']) +
              ` · ${when(order.created_at)}${order.seller?.full_name ? ` · ${t('by {0}', [order.seller.full_name])}` : ''}` +
              (priv?.deposit_reviewed_at ? `  ${t('✓ checked')}` : '')
            }
            v={money(priv?.deposit ?? 0, cur)}
          />
          {payments.map((p) => (
            <Row
              key={p.id}
              k={`${p.method ? t(p.method) : t('Payment')} · ${when(p.paid_at)}${p.who?.full_name ? ` · ${t('by {0}', [p.who.full_name])}` : ''}${p.note ? ` · ${p.note}` : ''}${p.reviewed_at ? `  ${t('✓ checked')}` : ''}`}
              v={money(p.amount, cur)}
              onLongPress={!edit.canMoney ? undefined : async () => {
                if (await confirm(t('Remove this payment?'), t('{0} from {1} will be deleted.', [money(p.amount, cur), when(p.paid_at)]), t('Remove'), true))
                  run(`pay-${p.id}`, () => deletePayment(p.id));
              }}
            />
          ))}
          {fullyPaid ? (
            <View style={st.paid}>
              <Text style={st.paidText}>{t('✓ Fully paid{0}', [m.balance < 0 ? t(' (overpaid {0})', [money(-m.balance, cur)]) : ''])}</Text>
            </View>
          ) : (
            <Row k={t('Balance due')} v={money(m.balance, cur)} strong wine />
          )}
                    {!fullyPaid ? ( // recording a payment: anyone of the branch, no permission (0030)
            <View style={[st.actions, { marginTop: 12, marginBottom: 0 }]}>
              <Btn title={t('＋ Record payment')} kind="soft" style={{ flex: 1 }} onPress={() => router.push(`/order/pay/${order.id}`)} />
              <Btn title={t('Paid in full')} style={{ flex: 1 }} onPress={() => router.push(`/order/pay/${order.id}?full=1`)} />
            </View>
          ) : null}
          {payments.length && edit.canMoney ? <Text style={[st.muted, { marginTop: 8 }]}>{t('Long-press a payment to remove it.')}</Text> : null}
        </Card>
      </Section>

      <Section title={t('History')}>
        <Timeline events={events} />
      </Section>

      {edit.canDetails ? (
      <Section title={t('⚠️ Urgent changes')}>
        <Card style={{ borderColor: '#F1D9A6', backgroundColor: '#FFFBF2' }}>
          <Text style={[st.muted, { marginBottom: 10 }]}>{t('Fix a mistake: move the status yourself. Setting In Stock or Delivered also switches every product ON.')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(Object.keys(STATUS) as OrderStatus[])
              .filter((s) => s !== order.status)
              .map((s) => (
                <Btn
                  key={s}
                  title={t('Set {0}', [t(STATUS[s].label)])}
                  kind="ghost"
                  busy={busy === s}
                  onPress={async () => {
                    if (await confirm(t('Set to {0}?', [t(STATUS[s].label)]), t('The worker will see the change right away.'), t('Change')))
                      run(s, () => ownerSetStatus(order.id, s));
                  }}
                />
              ))}
          </View>
{isOwner ? (
          <Btn
            title={t('Delete order')}
            kind="danger"
            style={{ marginTop: 14 }}
            busy={busy === 'delete'}
            onPress={async () => {
              if (await confirm(t('Delete this order?'), t('It disappears for everyone and goes to 🗑️ Deleted orders, where you can restore it with everything (products, payments, photos, history).'), t('Delete'), true))
                run('delete', async () => {
                  await deleteOrder(order);
                  router.back();
                });
            }}
          />
          ) : null}
        </Card>
      </Section>
      ) : null}
    </ScrollView>
  );
}

function LiveStatus({ order }: { order: Order }) {
  const rc = receivedCount(order);
  const steps: { key: string; label: string; at: string | null; done: boolean }[] = [
    { key: 'in_stock', label: rc.total ? t('All products received from the factories') : t('Received in stock'), at: order.received_at, done: order.status !== 'pending' },
    { key: 'delivered', label: order.status === 'delivered' && order.taker ? t('Delivered by {0}', [order.taker.full_name]) : t('Delivered'), at: order.delivered_at, done: order.status === 'delivered' },
  ];
  return (
    <Card style={st.live}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={st.liveTitle}>{t('● LIVE STATUS')}</Text>
        <StatusPill status={order.status} />
      </View>
      {order.status !== 'delivered' && rc.total ? (
        <View style={{ marginBottom: 10 }}>
          <ReceivedProgress {...rc} />
        </View>
      ) : null}
      {steps.map((s, i) => (
        <View key={s.key} style={st.step}>
          <View style={[st.dot, s.done && st.dotOn]}>{s.done ? <Text style={st.tick}>✓</Text> : <Text style={st.stepNo}>{i + 1}</Text>}</View>
          <View style={{ flex: 1 }}>
            <Text style={[st.stepLabel, !s.done && { color: C.muted }]}>{s.label}</Text>
            {s.done && s.at ? <Text style={st.muted}>{when(s.at)}</Text> : null}
          </View>
        </View>
      ))}
    </Card>
  );
}

// the worker's notes (and delivery undos) for this order, newest first. Never on the client PDF.
function TeamNotes({ events }: { events: OrderEvent[] }) {
  const notes = events.filter((e) => e.kind === 'note' || e.kind === 'delivery_undone').reverse();
  if (!notes.length) return null;
  return (
    <Card style={{ backgroundColor: '#FFF8E8', borderColor: '#F0DDB0' }}>
      <Text style={st.notesTitle}>{t('📝 Notes from the team ({0})', [notes.length])}</Text>
      {notes.map((n) => (
        <View key={n.id} style={st.noteRow}>
          <Text style={st.noteText}>
            {n.kind === 'delivery_undone' ? `↩️ ${t('Delivery undone')}: ` : ''}
            {n.note}
          </Text>
          <Text style={st.muted}>
            {n.who?.full_name ?? '—'} · {when(n.at)}
          </Text>
        </View>
      ))}
    </Card>
  );
}

function Timeline({ events }: { events: OrderEvent[] }) {
  if (!events.length) return <Text style={st.muted}>{t('No history yet.')}</Text>;
  return (
    <Card>
      {[...events].reverse().map((e) => (
        <View key={e.id} style={st.ev}>
          <Text style={st.evText}>
            {eventText(e).icon} {eventText(e).label}
            {e.who?.full_name ? <Text style={{ color: C.wine }}> · {e.who.full_name}</Text> : null}
          </Text>
          {eventText(e).note ? <Text style={st.evNote}>“{eventText(e).note}”</Text> : null}
          <Text style={st.muted}>{when(e.at)}</Text>
        </View>
      ))}
    </Card>
  );
}

function Row({ k, v, strong, wine, onLongPress }: { k: string; v: string; strong?: boolean; wine?: boolean; onLongPress?: () => void }) {
  return (
    <Pressable
      onLongPress={onLongPress}
      disabled={!onLongPress}
      style={[st.row, strong && { borderTopWidth: 1, borderTopColor: C.line, marginTop: 4, paddingTop: 8 }]}>
      <Text style={[st.rowK, strong && { fontWeight: '800', color: wine ? C.wine : C.ink }, { flex: 1, paddingRight: 8 }]}>{k}</Text>
      <Text style={[st.rowV, strong && { fontWeight: '800', color: wine ? C.wine : C.ink }]}>{v}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  actions: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  client: { fontSize: 18, fontWeight: '800', color: C.ink },
  title: { fontSize: 16, fontWeight: '600', color: C.ink },
  line: { fontSize: 15, color: C.muted, marginTop: 6, lineHeight: 21 },
  muted: { fontSize: 13, color: C.muted },
  live: { borderColor: C.wine, borderWidth: 1.5, borderRadius: R.lg },
  liveTitle: { color: C.wine, fontWeight: '800', letterSpacing: 1.5, fontSize: 12 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  dot: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.stone, alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: C.wine },
  tick: { color: C.white, fontWeight: '800' },
  stepNo: { color: C.grey, fontWeight: '700', fontSize: 12 },
  stepLabel: { fontSize: 15, fontWeight: '700', color: C.ink },
  ev: { paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: C.stone },
  evText: { fontSize: 14, color: C.ink, fontWeight: '600' },
  evNote: { fontSize: 14, color: C.danger, marginTop: 2 },
  notesTitle: { fontSize: 16, fontWeight: '800', color: C.ink, marginBottom: 4 },
  noteRow: { borderTopWidth: 1, borderTopColor: '#F0DDB0', paddingTop: 8, marginTop: 8 },
  noteText: { fontSize: 15, color: C.ink, lineHeight: 21 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  rowK: { fontSize: 15, color: C.muted },
  rowV: { fontSize: 15, color: C.ink, fontWeight: '600' },
  paid: { backgroundColor: '#E2F4E9', borderRadius: 8, padding: 10, marginTop: 8 },
  paidText: { color: '#1E7A43', fontWeight: '800', fontSize: 15 },
});

