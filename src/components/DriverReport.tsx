// 🚚 Private reports about a driver: the worker writes them, only the owner and the supervisor read them.
// The driver never sees them, the branches never see them.
import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { fetchReports, sendReport, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { when } from '@/lib/format';
import { t } from '@/lib/i18n';
import { C } from '@/lib/theme';
import { ownerLike, type Order, type StaffReport } from '@/lib/types';
import { NoteModal } from './NoteModal';
import { Btn, Card } from './ui';

// one report, as the owner reads it
export function ReportRow({ r, showOrder, showDriver }: { r: StaffReport; showOrder?: boolean; showDriver?: boolean }) {
  return (
    <View style={[st.row, !r.seen_at && st.unread]}>
      <Text style={st.text}>{r.body}</Text>
      <Text style={st.meta}>
        {[
          r.who?.full_name ?? '—',
          showDriver && r.driver?.name ? t('Driver: {0}', [r.driver.name]) : null,
          showOrder && r.order?.order_no ? r.order.order_no : null,
          when(r.created_at),
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
    </View>
  );
}

// owner / supervisor: the reports about the driver on this order (or about one driver). Nothing for anyone else.
export function DriverReports({ orderId, driverId }: { orderId?: string; driverId?: string }) {
  const isOwner = ownerLike(useAuth().profile?.role);
  const live = useLive(
    () => (isOwner ? fetchReports({ orderId, driverId }).catch(() => [] as StaffReport[]) : Promise.resolve([] as StaffReport[])),
    [isOwner, orderId, driverId],
    `drv-rep-${orderId ?? driverId}`,
    'staff_reports',
  );
  const list = (live.data ?? []).filter((r) => r.driver_id);
  if (!list.length) return null;
  return (
    <View style={st.box}>
      <Text style={st.head}>{t('⚠️ Reports about the driver ({0})', [list.length])}</Text>
      <Text style={st.private}>{t('Private: only you and the supervisor see these.')}</Text>
      {list.map((r) => (
        <ReportRow key={r.id} r={r} showOrder={!orderId} showDriver={!driverId} />
      ))}
    </View>
  );
}

// the worker, on an order that has a driver
export function WorkerDriverReport({ order }: { order: Order }) {
  const d = order.driver;
  const [writing, setWriting] = useState(false);
  const live = useLive(
    () => (d ? fetchReports({ orderId: order.id }).catch(() => [] as StaffReport[]) : Promise.resolve([] as StaffReport[])),
    [order.id, d?.id],
    `my-drv-rep-${order.id}`,
    'staff_reports',
  );
  if (!d) return null;
  const mine = (live.data ?? []).filter((r) => r.driver_id);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={st.label}>{t('🚚 Driver')}</Text>
          <Text style={st.name}>{d.name}</Text>
        </View>
        {d.phone ? <Btn title="📞" kind="soft" style={{ paddingHorizontal: 16 }} onPress={() => Linking.openURL(`tel:${d.phone}`)} /> : null}
      </View>
      {mine.map((r) => (
        <View key={r.id} style={st.row}>
          <Text style={st.text}>{r.body}</Text>
          <Text style={st.meta}>
            {when(r.created_at)} · {r.seen_at ? t('✓ Read by the owner') : t('⏳ Not read yet')}
          </Text>
        </View>
      ))}
      <Btn title={t('⚠️ Report about the driver')} kind="ghost" style={{ marginTop: 12 }} onPress={() => setWriting(true)} />
      {writing ? (
        <NoteModal
          title={t('⚠️ Report about {0}', [d.name])}
          hint={t('Late, rude, broke something, did not bring something back... Only the owner and the supervisor see it. The driver never sees it.')}
          label={t('What happened?')}
          placeholder={t('e.g. Came 2 hours late and scratched the coffee table.')}
          sendLabel={t('Send to owner')}
          onSend={async (m) => {
            await sendReport(m, d.id, order.id);
            await live.reload();
          }}
          onClose={() => setWriting(false)}
        />
      ) : null}
    </Card>
  );
}

const st = StyleSheet.create({
  box: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  head: { fontSize: 15, fontWeight: '800', color: C.danger },
  private: { fontSize: 12, color: C.muted, marginTop: 2 },
  row: { backgroundColor: '#FBECEA', borderRadius: 10, padding: 10, marginTop: 8 },
  unread: { borderWidth: 1.5, borderColor: C.danger },
  text: { fontSize: 15, color: C.ink, lineHeight: 21 },
  meta: { fontSize: 12, color: C.muted, marginTop: 4 },
  label: { fontSize: 13, color: C.muted, fontWeight: '600' },
  name: { fontSize: 17, color: C.ink, fontWeight: '800', marginTop: 2 },
});
