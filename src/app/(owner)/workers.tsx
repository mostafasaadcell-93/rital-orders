import { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, Btn, Card, Empty, Field, Loading, Section, Tag } from '@/components/ui';
import { fetchWorkers, manageWorkers } from '@/lib/api';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Profile } from '@/lib/types';

const randomPin = () => String(Math.floor(100000 + Math.random() * 900000));

export default function Workers() {
  const [workers, setWorkers] = useState<Profile[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState(randomPin);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setWorkers(await fetchWorkers());
      setErr(null);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, []);
  useEffect(() => {
    fetchWorkers()
      .then(setWorkers)
      .catch((e) => setErr(friendlyError(e)));
  }, []);

  async function add() {
    setBusy('add');
    try {
      const u = username.trim().toLowerCase();
      await manageWorkers({ action: 'create', full_name: name.trim(), username: u, pin });
      Alert.alert('Worker added ✅', `Send these to ${name.trim()}:\n\nUsername: ${u}\nPIN: ${pin}`);
      setName('');
      setUsername('');
      setPin(randomPin());
      await load();
    } catch (e) {
      Alert.alert('Could not add', friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function update(w: Profile, body: Record<string, unknown>, done?: string) {
    setBusy(w.id);
    try {
      await manageWorkers({ action: 'update', id: w.id, ...body });
      if (done) Alert.alert('Done', done);
      await load();
    } catch (e) {
      Alert.alert('Could not update', friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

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
      <Section title="Add a worker">
        <Card>
          <Field label="Full name" value={name} onChangeText={setName} placeholder="e.g. Ali Hassan" hint="You will see this name when he takes an order." />
          <Field label="Username" value={username} onChangeText={(v) => setUsername(v.replace(/\s/g, '').toLowerCase())} autoCapitalize="none" placeholder="e.g. ali" />
          <Field label="6-digit PIN" value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" />
          <Btn title="Add worker" onPress={add} busy={busy === 'add'} disabled={!name.trim() || username.length < 3 || pin.length !== 6} />
        </Card>
      </Section>

      <Section title="Workers">
        {err ? <Banner tone="error" text={err} /> : null}
        {!workers && !err ? <Loading /> : null}
        {workers && !workers.length ? <Empty title="No workers yet" text="Add the first one above." /> : null}
        {workers?.map((w) => (
          <Card key={w.id} style={!w.active && { opacity: 0.6 }}>
            <View style={st.head}>
              <View style={{ flex: 1 }}>
                <Text style={st.name}>{w.full_name}</Text>
                <Text style={st.user}>@{w.username}</Text>
              </View>
              {w.active ? <Tag text="Active" color="#1E7A43" bg="#E2F4E9" /> : <Tag text="Disabled" />}
            </View>
            <View style={st.btns}>
              <Btn
                title="New PIN"
                kind="soft"
                style={{ flex: 1 }}
                busy={busy === w.id}
                onPress={() => {
                  const p = randomPin();
                  update(w, { pin: p }, `New PIN for ${w.full_name}: ${p}`);
                }}
              />
              <Btn
                title={w.active ? 'Disable' : 'Enable'}
                kind={w.active ? 'ghost' : 'primary'}
                style={{ flex: 1 }}
                busy={busy === w.id}
                onPress={() => update(w, { active: !w.active })}
              />
            </View>
          </Card>
        ))}
        <Text style={st.note}>A disabled worker is logged out and can’t see any order. His name stays on the orders he handled.</Text>
      </Section>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center' },
  name: { fontSize: 17, fontWeight: '800', color: C.ink },
  user: { fontSize: 14, color: C.muted, marginTop: 2 },
  btns: { flexDirection: 'row', gap: 10, marginTop: 12 },
  note: { fontSize: 13, color: C.muted, marginTop: 4, lineHeight: 19 },
});
