import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { TrackedItems } from '@/components/TrackedItems';
import { Banner, Btn, Card, Empty, Loading, Section, StatusPill } from '@/components/ui';
import { fetchOrder, useLive } from '@/lib/api';
import { dayOnly, when } from '@/lib/format';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { doAction, nextAction, receivedCount } from '@/lib/worker-actions';
import { t } from '@/lib/i18n';

export default function Job() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => ({ o: await fetchOrder(id) }), [id]);
  const live = useLive(load, [id], `job-${id}`);
  const [busy, setBusy] = useState(false);

  if (!live.data) return live.error ? <Banner tone="error" text={friendlyError(live.error)} /> : <Loading />;
  const o = live.data.o;
  if (!o) return <Empty title={t('Order not found')} text={t('The owner may have removed it.')} />;

  const a = nextAction(o);
  const rc = receivedCount(o);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: o.order_no ?? t('Order') }} />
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
          <Text style={st.client}>{t('👤 Client: {0}', [o.client_name])}</Text>
          {o.delivery_date ? <Text style={st.line}>{t('🚚 Delivery: {0}', [dayOnly(o.delivery_date)])}</Text> : null}
          {o.notes ? (
            <View style={st.notes}>
              <Text style={st.notesText}>📝 {o.notes}</Text>
            </View>
          ) : null}
        </Card>

        <Card>
          {o.status === 'delivered' ? (
            <Text style={st.who}>{t('✅ Delivered {0} by {1}', [when(o.delivered_at), o.taker?.full_name ?? '—'])}</Text>
          ) : (
            <>
              <ReceivedProgress {...rc} />
              <Text style={[st.line, { marginTop: 8 }]}>
                {o.status === 'in_stock' ? t('📦 All in the stock since {0}. Pack it and deliver.', [when(o.received_at)]) : t('Switch ON each product below when it arrives from its factory.')}
              </Text>
            </>
          )}
          {o.branch?.phone ? (
            <Btn title={t('📞 Call {0}', [t(o.branch.name)])} kind="soft" style={{ marginTop: 12 }} onPress={() => Linking.openURL(`tel:${o.branch!.phone}`)} />
          ) : null}
        </Card>

        <Section title={t('Products ({0})', [o.items?.length ?? 0])}>
          <TrackedItems items={o.items ?? []} status={o.status} mode="worker" onChanged={live.reload} />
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
