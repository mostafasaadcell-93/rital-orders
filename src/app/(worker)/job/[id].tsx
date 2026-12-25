import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { WorkerDriverReport } from '@/components/DriverReport';
import { DriverConfirm } from '@/components/DriverPicker';
import { NoteModal } from '@/components/NoteModal';
import { TrackedItems } from '@/components/TrackedItems';
import { Banner, Btn, Card, Empty, Loading, Section, StatusPill } from '@/components/ui';
import { addOrderNote, fetchEvents, fetchOrder, undoDelivery, useLive } from '@/lib/api';
import { dayOnly, when } from '@/lib/format';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { doAction, nextAction, receivedCount } from '@/lib/worker-actions';
import { t } from '@/lib/i18n';

export default function Job() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => {
    const [o, ev] = await Promise.all([fetchOrder(id), fetchEvents(id).catch(() => [])]);
    return { o, ev };
  }, [id]);
  const live = useLive(load, [id], `job-${id}`);
  const [busy, setBusy] = useState(false);
  const [pickDriver, setPickDriver] = useState(false); // 🚚 which driver took it?
  const [writing, setWriting] = useState<'note' | 'undo' | null>(null);

  if (!live.data) return live.error ? <Banner tone="error" text={friendlyError(live.error)} /> : <Loading />;
  const o = live.data.o;
  if (!o) return <Empty title={t('Order not found')} text={t('The owner may have removed it.')} />;

  const a = nextAction(o);
  const notes = live.data.ev.filter((e) => e.kind === 'note' || e.kind === 'delivery_undone').reverse();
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
          {o.delivery_date ? <Text style={st.line}>{t('🚚 Client delivery: {0}', [dayOnly(o.delivery_date)])}</Text> : null}
          {o.factory_date ? <Text style={st.line}>{t('🏭 Factory delivery: {0}', [dayOnly(o.factory_date)])}</Text> : null}
          {o.notes ? (
            <View style={st.notes}>
              <Text style={st.notesText}>📝 {o.notes}</Text>
            </View>
          ) : null}
        </Card>

        <Card>
          {o.status === 'delivered' ? (
            <>
              <Text style={st.who}>{t('✅ Delivered {0} by {1}', [when(o.delivered_at), o.taker?.full_name ?? '—'])}</Text>
              {o.driver ? <Text style={[st.line, { marginTop: 4, fontWeight: '700' }]}>{t('🚚 Driver: {0}', [o.driver.name])}</Text> : null}
              <Text style={[st.line, { marginTop: 6 }]}>
                {t('Something broke on the way? Switch that product OFF below. The truck came back? Undo the delivery.')}
              </Text>
              <Btn title={t('↩️ Undo delivery')} kind="ghost" style={{ marginTop: 10 }} onPress={() => setWriting('undo')} />
            </>
          ) : (
            <>
              <ReceivedProgress {...rc} />
              <Text style={[st.line, { marginTop: 8 }]}>
                {o.status === 'in_stock'
                  ? t('📦 All in the stock since {0}. Pack it and deliver.', [when(o.received_at)])
                  : t('Switch ON each product below when it arrives from its factory.')}
              </Text>
            </>
          )}
          {o.branch?.phone ? (
            <Btn
              title={t('📞 Call {0}', [t(o.branch.name)])}
              kind="soft"
              style={{ marginTop: 12 }}
              onPress={() => Linking.openURL(`tel:${o.branch!.phone}`)}
            />
          ) : null}
        </Card>

        <WorkerDriverReport order={o} />

        <Card>
          <Text style={st.notesHead}>{t('📝 Notes to the owner')}</Text>
          <Text style={[st.line, { marginTop: 2 }]}>{t('Only the owner sees these. Never on the client PDF.')}</Text>
          {notes.map((n) => (
            <View key={n.id} style={st.noteRow}>
              <Text style={st.noteText}>
                {n.kind === 'delivery_undone' ? `↩️ ${t('Delivery undone')}: ` : ''}
                {n.note}
              </Text>
              <Text style={st.noteMeta}>
                {n.who?.full_name ?? '—'} · {when(n.at)}
              </Text>
            </View>
          ))}
          <Btn title={t('📝 Write a note to the owner')} kind="soft" style={{ marginTop: 10 }} onPress={() => setWriting('note')} />
        </Card>

        <Section title={t('Products ({0})', [o.items?.length ?? 0])}>
          <TrackedItems items={o.items ?? []} status={o.status} mode="worker" onChanged={live.reload} />
        </Section>
      </ScrollView>

      {writing === 'note' ? (
        <NoteModal
          title={t('📝 Note to the owner')}
          hint={t('Anything about this order: client asked something, delivery problem, missing part... Only the owner sees it.')}
          label={t('Your note')}
          placeholder={t('e.g. Client wants delivery after 5 PM. Building has no elevator.')}
          sendLabel={t('Send to owner')}
          onSend={async (m) => {
            await addOrderNote(o.id, m);
            await live.reload();
          }}
          onClose={() => setWriting(null)}
        />
      ) : null}
      {writing === 'undo' ? (
        <NoteModal
          title={t('↩️ Undo delivery')}
          hint={t('The order goes back to In Stock. Write why, the owner sees it right away.')}
          label={t('Why?')}
          placeholder={t('e.g. Client was not home, truck came back.')}
          sendLabel={t('Undo delivery')}
          onSend={async (m) => {
            await undoDelivery(o.id, m);
            await live.reload();
          }}
          onClose={() => setWriting(null)}
        />
      ) : null}
      {a ? (
        <View style={st.bar}>
          <Btn
            title={a.label}
            big
            busy={busy}
            onPress={async () => {
              if (a.needsDriver) return setPickDriver(true);
              setBusy(true);
              await doAction(a);
              await live.reload();
              setBusy(false);
            }}
          />
        </View>
      ) : null}
      {pickDriver && a ? (
        <DriverConfirm
          title={t('🚚 Which driver took it?')}
          sub={t('{0} · {1}', [o.order_no ?? '', o.client_name])}
          initial={o.driver_id}
          confirmLabel={(n) => t('✓ On the truck with {0}', [n])}
          onConfirm={async (id) => {
            await a.run(id);
            await live.reload();
          }}
          onClose={() => setPickDriver(false)}
        />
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
  notesHead: { fontSize: 16, fontWeight: '800', color: C.ink },
  noteRow: { backgroundColor: '#FDF1D8', borderRadius: R.md, padding: 10, marginTop: 8 },
  noteText: { fontSize: 15, color: C.ink, lineHeight: 21 },
  noteMeta: { fontSize: 12, color: C.muted, marginTop: 4 },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    paddingBottom: 30,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
