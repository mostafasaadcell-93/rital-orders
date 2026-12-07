import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FactoryPdfModal } from '@/components/FactoryPdfModal';
import { BranchTag, ItemsView } from '@/components/order-bits';
import { Banner, Btn, Card, Empty, Loading, Section, StatusPill } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { computeMoney, deleteOrder, deletePayment, fetchEvents, fetchOrder, fetchPayments, fetchPrivate, ownerRelease, ownerSetStatus, useLive } from '@/lib/api';
import { dayOnly, money, totals, when } from '@/lib/format';
import { discardFromOutbox, useOutbox } from '@/lib/outbox';
import { shareOrderPdf } from '@/lib/pdf';
import { friendlyError } from '@/lib/supabase';
import { C, R, STATUS } from '@/lib/theme';
import type { Order, OrderEvent, OrderStatus } from '@/lib/types';
import { ask, say } from '@/lib/dialog';
import { titleFromItems } from '@/lib/drafts';

const EVENT_TEXT: Record<string, string> = {
  created: 'Order created',
  taken: 'Taken',
  released: 'Released (no worker)',
  pending: 'Set back to Pending',
  in_stock: 'Received in stock',
  delivered: 'Delivered to the client',
  edited: 'Order edited',
};

const confirm = ask;

export default function OwnerOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isOwner = useAuth().profile?.role === 'owner'; // employees can't delete
  const waitingJob = useOutbox().find((j) => j.draft.id === id);

  const load = useCallback(async () => {
    const [order, priv, events, payments] = await Promise.all([fetchOrder(id), fetchPrivate(id), fetchEvents(id), fetchPayments(id)]);
    return { order, priv, events, payments };
  }, [id]);
  const live = useLive(load, [id], `order-${id}`);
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
      say('Could not do that', friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  if (waitingJob && !order) {
    const d = waitingJob.draft;
    return (
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Banner tone="warn" text="⏳ Saved on this phone. It uploads by itself as soon as there is internet, then workers can see it." />
        <Card>
          <Text style={st.client}>{d.client_name}</Text>
          <Text style={st.title}>{titleFromItems(d.items)}</Text>
          <Text style={st.muted}>{d.items.length} item(s)</Text>
        </Card>
        {waitingJob.lastError ? <Text style={[st.muted, { marginBottom: 12 }]}>Last try: {waitingJob.lastError}</Text> : null}
        <View style={{ gap: 10 }}>
          <Btn title="Edit" kind="ghost" onPress={() => router.push(`/order/edit/${id}`)} />
          <Btn
            title="Discard this order"
            kind="danger"
            onPress={async () => {
              if (await confirm('Discard order?', 'It was never uploaded. This cannot be undone.', 'Discard', true)) {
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
  if (!order) return <Empty title="Order not found" text="It may have been deleted." />;

  const cur = priv?.currency ?? 'USD';
  const t = totals(order.items ?? [], priv?.item_prices ?? {}, priv?.discount ?? 0, priv?.delivery_fee ?? 0, priv?.deposit ?? 0);
  const m = computeMoney(order, priv, payments);
  const fullyPaid = m.total > 0 && m.balance <= 0;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}>
      <Stack.Screen options={{ title: order.order_no ?? 'Order' }} />

      <LiveStatus order={order} />

      <View style={[st.actions, { marginBottom: 10 }]}>
        <Btn title="📄 PDF client" style={{ flex: 1 }} busy={busy === 'pdf'} onPress={() => run('pdf', () => shareOrderPdf(order, priv, payments))} />
        <Btn title="🏭 PDF factory" kind="soft" style={{ flex: 1 }} onPress={() => setFactoryOpen(true)} />
      </View>
      <View style={st.actions}>
        <Btn title="✏️ Edit order" kind="ghost" style={{ flex: 1 }} onPress={() => router.push(`/order/edit/${order.id}`)} />
      </View>
      {factoryOpen ? (
        <FactoryPdfModal visible order={order} priv={priv} payments={payments} onClose={() => setFactoryOpen(false)} onSent={() => void live.reload()} />
      ) : null}

      <Section title="Client">
        <Card>
          <Text style={st.client}>{order.client_name}</Text>
          {priv?.client_phone ? <Text style={st.line}>📞 {priv.client_phone}</Text> : null}
          {priv?.client_address ? <Text style={st.line}>📍 {priv.client_address}</Text> : null}
          {priv?.client_phone ? (
            <View style={[st.actions, { marginTop: 10, marginBottom: 0 }]}>
              <Btn title="Call" kind="soft" style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${priv.client_phone}`)} />
              <Btn
                title="WhatsApp"
                kind="soft"
                style={{ flex: 1 }}
                onPress={() => Linking.openURL(`https://wa.me/${priv.client_phone!.replace(/[^\d]/g, '')}`)}
              />
            </View>
          ) : null}
        </Card>
      </Section>

      <Section title="Order">
        <Card>
          <BranchTag id={order.branch_id} name={order.branch?.name} />
          <Text style={[st.title, { marginTop: 8 }]}>{order.title}</Text>
          {order.delivery_date ? <Text style={st.line}>🚚 Delivery: {dayOnly(order.delivery_date)}</Text> : null}
          {order.notes ? <Text style={st.line}>📝 {order.notes}</Text> : null}
          {priv?.owner_notes ? <Text style={[st.line, { color: C.wine }]}>🔒 {priv.owner_notes}</Text> : null}
        </Card>
      </Section>

      <Section title={`Items (${order.items?.length ?? 0})`}>
        <ItemsView items={order.items ?? []} prices={priv?.item_prices ?? {}} currency={cur} />
      </Section>

      <Section title="🔒 Payment">
        <Card>
          <Row k="Subtotal" v={money(t.subtotal, cur)} />
          {priv?.discount ? <Row k="Discount" v={'-' + money(priv.discount, cur)} /> : null}
          {priv?.delivery_fee ? <Row k="Delivery" v={money(priv.delivery_fee, cur)} /> : null}
          <Row k="Total" v={money(t.total, cur)} strong />
          <Row k={`Deposit${priv?.payment_method ? ` (${priv.payment_method})` : ''}`} v={money(priv?.deposit ?? 0, cur)} />
          {payments.map((p) => (
            <Row
              key={p.id}
              k={`${p.method ?? 'Payment'} · ${when(p.paid_at)}${p.note ? ` · ${p.note}` : ''}`}
              v={money(p.amount, cur)}
              onLongPress={async () => {
                if (await confirm('Remove this payment?', `${money(p.amount, cur)} from ${when(p.paid_at)} will be deleted.`, 'Remove', true))
                  run(`pay-${p.id}`, () => deletePayment(p.id));
              }}
            />
          ))}
          {fullyPaid ? (
            <View style={st.paid}>
              <Text style={st.paidText}>✓ Fully paid{m.balance < 0 ? ` (overpaid ${money(-m.balance, cur)})` : ''}</Text>
            </View>
          ) : (
            <Row k="Balance due" v={money(m.balance, cur)} strong wine />
          )}
          {!fullyPaid ? (
            <View style={[st.actions, { marginTop: 12, marginBottom: 0 }]}>
              <Btn title="＋ Record payment" kind="soft" style={{ flex: 1 }} onPress={() => router.push(`/order/pay/${order.id}`)} />
              <Btn title="Paid in full" style={{ flex: 1 }} onPress={() => router.push(`/order/pay/${order.id}?full=1`)} />
            </View>
          ) : null}
          {payments.length ? <Text style={[st.muted, { marginTop: 8 }]}>Long-press a payment to remove it.</Text> : null}
        </Card>
      </Section>

      <Section title="History">
        <Timeline events={events} />
      </Section>

      <Section title="⚠️ Urgent changes">
        <Card style={{ borderColor: '#F1D9A6', backgroundColor: '#FFFBF2' }}>
          <Text style={[st.muted, { marginBottom: 10 }]}>Fix a mistake: move the status, or free the order so another worker can take it.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(Object.keys(STATUS) as OrderStatus[])
              .filter((s) => s !== order.status)
              .map((s) => (
                <Btn
                  key={s}
                  title={`Set ${STATUS[s].label}`}
                  kind="ghost"
                  busy={busy === s}
                  onPress={async () => {
                    if (await confirm(`Set to ${STATUS[s].label}?`, 'The worker will see the change right away.', 'Change'))
                      run(s, () => ownerSetStatus(order.id, s));
                  }}
                />
              ))}
            {order.taken_by ? (
              <Btn
                title={`Free from ${order.taker?.full_name?.split(' ')[0] ?? 'worker'}`}
                kind="ghost"
                busy={busy === 'release'}
                onPress={async () => {
                  if (await confirm('Free this order?', `${order.taker?.full_name ?? 'The worker'} will lose it and any worker can take it.`, 'Free it'))
                    run('release', () => ownerRelease(order.id));
                }}
              />
            ) : null}
          </View>
{isOwner ? (
          <Btn
            title="Delete order"
            kind="danger"
            style={{ marginTop: 14 }}
            busy={busy === 'delete'}
            onPress={async () => {
              if (await confirm('Delete this order?', 'The order, its photos and its history are removed for everyone. This cannot be undone.', 'Delete', true))
                run('delete', async () => {
                  await deleteOrder(order);
                  router.back();
                });
            }}
          />
          ) : null}
        </Card>
      </Section>
    </ScrollView>
  );
}

function LiveStatus({ order }: { order: Order }) {
  const steps: { key: OrderStatus | 'taken'; label: string; at: string | null; done: boolean }[] = [
    { key: 'taken', label: order.taker ? `Taken by ${order.taker.full_name}` : 'Not taken yet', at: order.taken_at, done: !!order.taken_by },
    { key: 'in_stock', label: 'Received in stock', at: order.received_at, done: order.status !== 'pending' },
    { key: 'delivered', label: 'Delivered', at: order.delivered_at, done: order.status === 'delivered' },
  ];
  return (
    <Card style={st.live}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={st.liveTitle}>● LIVE STATUS</Text>
        <StatusPill status={order.status} />
      </View>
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

function Timeline({ events }: { events: OrderEvent[] }) {
  if (!events.length) return <Text style={st.muted}>No history yet.</Text>;
  return (
    <Card>
      {[...events].reverse().map((e) => (
        <View key={e.id} style={st.ev}>
          <Text style={st.evText}>
            {EVENT_TEXT[e.kind] ?? e.kind}
            {e.who?.full_name ? <Text style={{ color: C.wine }}> · {e.who.full_name}</Text> : null}
          </Text>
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
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  rowK: { fontSize: 15, color: C.muted },
  rowV: { fontSize: 15, color: C.ink, fontWeight: '600' },
  paid: { backgroundColor: '#E2F4E9', borderRadius: 8, padding: 10, marginTop: 8 },
  paidText: { color: '#1E7A43', fontWeight: '800', fontSize: 15 },
});

