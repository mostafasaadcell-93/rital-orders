// 🚚 Drivers (owner only): the list, how many orders each one took, add a driver
import { Redirect, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, Btn, Card, Empty, Field, Loading, Section, Tag } from '@/components/ui';
import { addDriver, countDriverOrders, fetchDrivers } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { say } from '@/lib/dialog';
import { t, tn } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Driver } from '@/lib/types';
import { ownerLike } from '@/lib/types';

export default function Drivers() {
  const router = useRouter();
  const isOwner = ownerLike(useAuth().profile?.role);
  const [list, setList] = useState<Driver[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [d, c] = await Promise.all([fetchDrivers(), countDriverOrders()]);
      setList(d);
      setCounts(c);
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

  async function add() {
    if (name.trim().length < 2) return say(t('Driver name'), t('Write the driver’s name.'));
    setBusy(true);
    try {
      await addDriver(name, phone);
      setName('');
      setPhone('');
      setAdding(false);
      await load();
    } catch (e) {
      say(t('Could not add'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!isOwner) return <Redirect href="/orders" />;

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
      <Stack.Screen options={{ title: t('Drivers') }} />
      <Text style={st.intro}>{t('Every driver with all the orders he took, from all 3 branches. Drivers are chosen on each order (by you or the employees).')}</Text>
      {err ? <Banner tone="error" text={err} /> : null}
      {!list && !err ? <Loading /> : null}
      {list && !list.length ? <Empty title={t('No drivers yet')} text={t('Add the first one below, or from any order.')} /> : null}
      {list?.map((d) => (
        <Card key={d.id} onPress={() => router.push(`/driver/${d.id}`)}>
          <View style={st.row}>
            <View style={{ flex: 1 }}>
              <Text style={st.name}>🚚 {d.name}</Text>
              {d.phone ? <Text style={st.phone}>{d.phone}</Text> : null}
            </View>
            <Tag text={tn(counts[d.id] ?? 0, '1 order', '{0} orders')} />
          </View>
        </Card>
      ))}

      <Section title={t('Add a driver')}>
        {adding ? (
          <Card>
            <Field label={t('Driver name')} value={name} onChangeText={setName} placeholder={t('e.g. Ahmad')} />
            <Field label={t('Phone (optional)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+961 70 000 000" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn title={t('Cancel')} kind="ghost" style={{ flex: 1 }} onPress={() => setAdding(false)} />
              <Btn title={t('Add driver')} style={{ flex: 1.4 }} busy={busy} onPress={add} />
            </View>
          </Card>
        ) : (
          <Btn title={t('＋ Add driver')} kind="soft" onPress={() => setAdding(true)} />
        )}
      </Section>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  intro: { fontSize: 14, color: C.muted, marginBottom: 14, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontSize: 17, fontWeight: '800', color: C.ink },
  phone: { fontSize: 14, color: C.muted, marginTop: 3 },
});
