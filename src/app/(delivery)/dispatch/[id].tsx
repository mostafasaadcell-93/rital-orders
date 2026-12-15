// 🚚 Delivery supervisor: one order. Products (no prices), where to deliver, and the driver.
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DriverLine } from '@/components/DriverPicker';
import { BranchTag, ItemsView, ReceivedProgress } from '@/components/order-bits';
import { Banner, Btn, Card, Loading, StatusPill } from '@/components/ui';
import { fetchDeliveryInfo, fetchOrder, useLive, type DeliveryInfo } from '@/lib/api';
import { dayOnly } from '@/lib/format';
import { t } from '@/lib/i18n';
import { waNumber } from '@/lib/phone';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import { receivedCount } from '@/lib/worker-actions';

export default function DispatchOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const live = useLive(() => fetchOrder(id), [id], `dispatch-${id}`);
  const [info, setInfo] = useState<DeliveryInfo | null>(null);
  useEffect(() => {
    fetchDeliveryInfo([id])
      .then((m) => setInfo(m[id] ?? null))
      .catch(() => {});
  }, [id]);

  if (live.error && !live.data) return <Banner tone="error" text={friendlyError(live.error)} />;
  const o = live.data;
  if (!o) return <Loading />;
  const rc = receivedCount(o);

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 50 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}>
      <Card>
        <View style={st.top}>
          <Text style={st.no}>{o.order_no}</Text>
          <StatusPill status={o.status} />
        </View>
        <Text style={st.client}>👤 {o.client_name}</Text>
        <View style={{ flexDirection: 'row', marginTop: 6 }}>
          <BranchTag id={o.branch_id} name={o.branch?.name} />
        </View>
        <Text style={st.line}>{o.delivery_date ? t('📅 Delivery: {0}', [dayOnly(o.delivery_date)]) : t('📅 No delivery date yet')}</Text>
        {o.status !== 'delivered' ? <ReceivedProgress {...rc} /> : null}
      </Card>

      <Card>
        <Text style={st.section}>{t('📍 Where to deliver')}</Text>
        <Text style={st.addr}>{info?.client_address || t('No address written on this order.')}</Text>
        {[info?.client_phone, info?.client_phone2].filter((n): n is string => !!n).map((n, k) => (
          <View key={k} style={{ marginTop: 10 }}>
            {info?.client_phone2 ? <Text style={st.line}>📞 {n}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Btn title={t('📞 Call client')} kind="soft" style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${n}`)} />
              <Btn title={t('💬 WhatsApp')} kind="ghost" style={{ flex: 1 }} onPress={() => Linking.openURL(`https://wa.me/${waNumber(n)}`)} />
            </View>
          </View>
        ))}
        {o.notes ? <Text style={[st.line, { color: C.ink }]}>📝 {o.notes}</Text> : null}
      </Card>

      <Card>
        <DriverLine order={o} onChanged={() => void live.reload()} />
      </Card>

      <Text style={st.section}>{t('Products')}</Text>
      <ItemsView items={o.items ?? []} />
    </ScrollView>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  no: { fontSize: 20, fontWeight: '800', color: C.wine },
  client: { fontSize: 18, fontWeight: '800', color: C.ink, marginTop: 4 },
  line: { fontSize: 14, color: C.muted, marginTop: 8 },
  section: { fontSize: 15, fontWeight: '800', color: C.ink, marginBottom: 6, marginTop: 4 },
  addr: { fontSize: 16, color: C.ink, lineHeight: 22 },
});
