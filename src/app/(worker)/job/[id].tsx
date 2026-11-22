import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchTag, ItemsView } from '@/components/order-bits';
import { Banner, Btn, Card, Empty, Loading, Section, StatusPill } from '@/components/ui';
import { fetchOrder, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dayOnly, when } from '@/lib/format';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { doAction, nextAction } from '@/lib/worker-actions';

export default function Job() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const me = profile!.id;
  const load = useCallback(async () => ({ o: await fetchOrder(id) }), [id]);
  const live = useLive(load, [id], `job-${id}`);
  const [busy, setBusy] = useState(false);

  if (!live.data) return live.error ? <Banner tone="error" text={friendlyError(live.error)} /> : <Loading />;
  const o = live.data.o;
  if (!o) return <Empty title="Order not found" text="The owner may have removed it." />;

  const a = nextAction(o, me);
  const mine = o.taken_by === me;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: o.order_no ?? 'Order' }} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 130 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}>
        <Card>
          <View style={st.top}>
            <BranchTag id={o.branch_id} name={o.branch?.name} />
            <StatusPill status={o.status} />
          </View>
          <Text style={st.title}>{o.title}</Text>
          <Text style={st.client}>👤 Client: {o.client_name}</Text>
          {o.delivery_date ? <Text style={st.line}>🚚 Delivery: {dayOnly(o.delivery_date)}</Text> : null}
          {o.notes ? (
            <View style={st.notes}>
              <Text style={st.notesText}>📝 {o.notes}</Text>
            </View>
          ) : null}
        </Card>

        <Card>
          <Text style={st.who}>
            {o.status === 'delivered'
              ? `✅ Delivered ${when(o.delivered_at)} by ${o.taker?.full_name ?? '—'}`
              : mine
                ? `👷 You took this order ${when(o.taken_at)}`
                : o.taker
                  ? `🔒 Taken by ${o.taker.full_name}`
                  : '🟡 Nobody has taken this order yet'}
          </Text>
          {o.received_at && o.status !== 'pending' ? <Text style={st.line}>📦 Received {when(o.received_at)}</Text> : null}
          {o.branch?.phone ? (
            <Btn
              title={`📞 Call ${o.branch.name}`}
              kind="soft"
              style={{ marginTop: 12 }}
              onPress={() => Linking.openURL(`tel:${o.branch!.phone}`)}
            />
          ) : null}
        </Card>

        <Section title={`Items (${o.items?.length ?? 0})`}>
          <ItemsView items={o.items ?? []} />
        </Section>
      </ScrollView>

      {a ? (
        <View style={st.bar}>
          <Btn
            title={a.label}
            big
            busy={busy}
            onPress={async () => {
              setBusy(true);
              await doAction(a);
              await live.reload();
              setBusy(false);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '800', color: C.ink, marginTop: 10 },
  client: { fontSize: 16, color: C.ink, marginTop: 6, fontWeight: '600' },
  line: { fontSize: 15, color: C.muted, marginTop: 6 },
  notes: { backgroundColor: '#FDF1D8', borderRadius: R.md, padding: 10, marginTop: 10 },
  notesText: { color: C.ink, fontSize: 15, lineHeight: 21 },
  who: { fontSize: 16, fontWeight: '700', color: C.ink },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 30, backgroundColor: 'rgba(255,255,255,0.96)', borderTopWidth: 1, borderTopColor: C.line },
});
