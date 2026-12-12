// One order as the stock team sees it, for the accountant: read only, no buttons.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { TrackedItems } from '@/components/TrackedItems';
import { Banner, Card, Empty, Loading, Section, StatusPill } from '@/components/ui';
import { fetchEvents, fetchOrder, useLive } from '@/lib/api';
import { eventText } from '@/lib/event-text';
import { dayOnly, when } from '@/lib/format';
import { t } from '@/lib/i18n';
import { C, R } from '@/lib/theme';
import { receivedCount } from '@/lib/worker-actions';

export default function StockOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => {
    const [o, ev] = await Promise.all([fetchOrder(id), fetchEvents(id).catch(() => [])]);
    return { o, ev };
  }, [id]);
  const live = useLive(load, [id], `acc-order-${id}`);

  if (!live.data) return live.error ? <Banner tone="error" text={live.error} /> : <Loading />;
  const { o, ev } = live.data;
  if (!o) return <Empty title={t('Order not found')} text={t('It may have been deleted.')} />;
  const rc = receivedCount(o);
  const notes = ev.filter((e) => e.kind === 'note' || e.kind === 'delivery_undone').reverse();

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}>
      <Stack.Screen options={{ title: o.order_no ?? t('Order') }} />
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
          <Text style={st.who}>{t('✅ Delivered {0} by {1}', [when(o.delivered_at), o.taker?.full_name ?? '—'])}</Text>
        ) : (
          <>
            <ReceivedProgress {...rc} />
            {o.status === 'in_stock' ? <Text style={[st.line, { marginTop: 8 }]}>{t('📦 All in the stock since {0}.', [when(o.received_at)])}</Text> : null}
          </>
        )}
      </Card>

      {notes.length ? (
        <Card style={{ backgroundColor: '#FFF8E8', borderColor: '#F0DDB0' }}>
          <Text style={st.head}>{t('📝 Notes from the team ({0})', [notes.length])}</Text>
          {notes.map((n) => (
            <View key={n.id} style={st.noteRow}>
              <Text style={st.notesText}>
                {n.kind === 'delivery_undone' ? `↩️ ${t('Delivery undone')}: ` : ''}
                {n.note}
              </Text>
              <Text style={st.meta}>
                {n.who?.full_name ?? '—'} · {when(n.at)}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Section title={t('Products ({0})', [o.items?.length ?? 0])}>
        <TrackedItems items={o.items ?? []} status={o.status} mode="viewer" onChanged={live.reload} />
      </Section>

      <Section title={t('History')}>
        <Card>
          {!ev.length ? <Text style={st.meta}>{t('No history yet.')}</Text> : null}
          {[...ev].reverse().map((e) => (
            <View key={e.id} style={st.ev}>
              <Text style={st.evText}>
                {eventText(e).icon} {eventText(e).label}
                {e.who?.full_name ? <Text style={{ color: C.wine }}> · {e.who.full_name}</Text> : null}
              </Text>
              {eventText(e).note ? <Text style={st.evNote}>“{eventText(e).note}”</Text> : null}
              <Text style={st.meta}>{when(e.at)}</Text>
            </View>
          ))}
        </Card>
      </Section>
    </ScrollView>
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
  head: { fontSize: 16, fontWeight: '800', color: C.ink, marginBottom: 4 },
  noteRow: { borderTopWidth: 1, borderTopColor: '#F0DDB0', paddingTop: 8, marginTop: 8 },
  meta: { fontSize: 12, color: C.muted, marginTop: 4 },
  ev: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line },
  evText: { fontSize: 14, color: C.ink, fontWeight: '600' },
  evNote: { fontSize: 14, color: C.danger, marginTop: 2 },
});
