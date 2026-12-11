// 🚚 One driver (owner only): call, edit, and every order he took, newest first, by day
import { Redirect, Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DriverReports } from '@/components/DriverReport';
import { BranchTag } from '@/components/order-bits';
import { Banner, Btn, Card, Empty, Field, Loading, Section, StatusPill } from '@/components/ui';
import { fetchDriverOrders, fetchDrivers, updateDriver } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ask, say } from '@/lib/dialog';
import { dayLabel, when } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Driver, Order } from '@/lib/types';
import { ownerLike } from '@/lib/types';

export default function DriverPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isOwner = ownerLike(useAuth().profile?.role);
  const [driver, setDriver] = useState<Driver | null | undefined>(undefined);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [all, o] = await Promise.all([fetchDrivers(), fetchDriverOrders(id)]);
      setDriver(all.find((d) => d.id === id) ?? null);
      setOrders(o);
      setErr(null);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // grouped by the day he got the order
  const groups = useMemo(() => {
    const out: { day: string; list: Order[] }[] = [];
    for (const o of orders ?? []) {
      const day = dayLabel(o.driver_set_at ?? o.created_at);
      const g = out.find((x) => x.day === day);
      if (g) g.list.push(o);
      else out.push({ day, list: [o] });
    }
    return out;
  }, [orders]);

  if (!isOwner) return <Redirect href="/orders" />;
  if (driver === undefined && !err) return <Loading />;
  if (!driver) return <Empty title={t('Driver not found')} text={t('It may have been deleted.')} />;

  async function save() {
    if (name.trim().length < 2) return say(t('Driver name'), t('Write the driver’s name.'));
    setBusy(true);
    try {
      await updateDriver(driver!.id, { name: name.trim(), phone: phone.trim() || null });
      setEditing(false);
      await load();
    } catch (e) {
      say(t('Could not save'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const delivered = (orders ?? []).filter((o) => o.status === 'delivered').length;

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
      <Stack.Screen options={{ title: driver.name }} />
      {err ? <Banner tone="error" text={err} /> : null}
      <Card>
        {editing ? (
          <>
            <Field label={t('Driver name')} value={name} onChangeText={setName} />
            <Field label={t('Phone (optional)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn title={t('Cancel')} kind="ghost" style={{ flex: 1 }} onPress={() => setEditing(false)} />
              <Btn title={t('Save')} style={{ flex: 1.4 }} busy={busy} onPress={save} />
            </View>
          </>
        ) : (
          <>
            <Text style={st.name}>🚚 {driver.name}</Text>
            {driver.phone ? <Text style={st.phone}>{driver.phone}</Text> : null}
            <Text style={st.stats}>
              {tn(orders?.length ?? 0, '1 order', '{0} orders')} · {t('{0} delivered', [delivered])}
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              {driver.phone ? <Btn title={t('📞 Call')} kind="soft" style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${driver.phone}`)} /> : null}
              <Btn
                title={t('Edit name / phone')}
                kind="ghost"
                style={{ flex: 1 }}
                onPress={() => {
                  setName(driver.name);
                  setPhone(driver.phone ?? '');
                  setEditing(true);
                }}
              />
            </View>
            <Btn
              title={t('Remove this driver')}
              kind="ghost"
              style={{ marginTop: 10 }}
              onPress={async () => {
                if (!(await ask(t('Remove {0}?', [driver.name]), t('He disappears from the drivers list. His name stays on the orders he took.'), t('Remove'), true))) return;
                try {
                  await updateDriver(driver.id, { active: false });
                  router.back();
                } catch (e) {
                  say(t('Could not remove'), friendlyError(e));
                }
              }}
            />
            <DriverReports driverId={driver.id} />
          </>
        )}
      </Card>

      <Section title={t('Orders history ({0})', [orders?.length ?? 0])}>
        {!orders ? <Loading /> : null}
        {orders && !orders.length ? <Empty title={t('No orders yet')} text={t('Choose this driver on an order and it shows here.')} /> : null}
        {groups.map((g) => (
          <View key={g.day}>
            <Text style={st.day}>📅 {g.day}</Text>
            {g.list.map((o) => (
              <Card key={o.id} onPress={() => router.push(`/order/${o.id}`)}>
                <View style={st.top}>
                  <Text style={st.no}>{o.order_no}</Text>
                  <StatusPill status={o.status} />
                </View>
                <Text style={st.client}>{o.client_name}</Text>
                <Text style={st.title} numberOfLines={1}>
                  {o.title}
                </Text>
                <View style={[st.top, { marginTop: 8 }]}>
                  <BranchTag id={o.branch_id} name={o.branch?.name} />
                  <Text style={st.meta}>{o.status === 'delivered' ? t('Delivered {0}', [when(o.delivered_at)]) : when(o.driver_set_at)}</Text>
                </View>
              </Card>
            ))}
          </View>
        ))}
      </Section>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  name: { fontSize: 22, fontWeight: '800', color: C.ink },
  phone: { fontSize: 15, color: C.muted, marginTop: 4 },
  stats: { fontSize: 14, color: C.ink, fontWeight: '600', marginTop: 8 },
  day: { fontSize: 15, fontWeight: '800', color: C.ink, marginTop: 6, marginBottom: 8 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  no: { fontSize: 15, fontWeight: '800', color: C.wine, letterSpacing: 0.5 },
  client: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 6 },
  title: { fontSize: 14, color: C.muted, marginTop: 2 },
  meta: { fontSize: 12, color: C.muted },
});
