// 🏭 Factories: the list (owner adds/edits), each with its count of PDFs sent
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, Btn, Card, Empty, Field, Loading, Section, Tag } from '@/components/ui';
import { addFactory, countFactorySends, fetchFactories } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { say } from '@/lib/dialog';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Factory } from '@/lib/types';

export default function Factories() {
  const router = useRouter();
  const isOwner = useAuth().profile?.role === 'owner';
  const [list, setList] = useState<Factory[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [f, c] = await Promise.all([fetchFactories(), countFactorySends()]);
      setList(f);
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
    if (name.trim().length < 2) return say('Name', 'Enter the factory name.');
    setBusy(true);
    try {
      await addFactory(name, phone, nameAr);
      setName('');
      setNameAr('');
      setPhone('');
      setAdding(false);
      await load();
    } catch (e) {
      say('Could not add', friendlyError(e));
    } finally {
      setBusy(false);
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
      <Text style={st.intro}>Each factory keeps the history of the order PDFs sent to it (products only, no prices).</Text>
      {err ? <Banner tone="error" text={err} /> : null}
      {!list && !err ? <Loading /> : null}
      {list && !list.length ? <Empty title="No factories yet" text={isOwner ? 'Add the first one below.' : 'The owner adds them.'} /> : null}

      {list?.map((f) => (
        <Card key={f.id} onPress={() => router.push(`/factory/${f.id}`)}>
          <View style={st.row}>
            <Text style={st.icon}>🏭</Text>
            <View style={{ flex: 1 }}>
              <Text style={st.name}>{f.name}</Text>
              {f.name_ar ? <Text style={st.ar}>{f.name_ar}</Text> : null}
              {f.phone ? <Text style={st.phone}>{f.phone}</Text> : null}
            </View>
            <Tag text={`${counts[f.id] ?? 0} PDF${(counts[f.id] ?? 0) === 1 ? '' : 's'}`} color={C.wine} bg={C.wineSoft} />
            <Text style={st.arrow}>›</Text>
          </View>
        </Card>
      ))}

      {isOwner ? (
        <Section title="Add a factory">
          {adding ? (
            <Card>
              <Field label="Name (English)" value={name} onChangeText={setName} placeholder="e.g. Mohamad Assaf" />
              <Field label="Name (Arabic)" value={nameAr} onChangeText={setNameAr} placeholder="مثال: محمد عساف" style={{ textAlign: 'right' }} />
              <Field label="Phone (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+961 ..." />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Btn title="Cancel" kind="ghost" style={{ flex: 1 }} onPress={() => setAdding(false)} />
                <Btn title="Add factory" style={{ flex: 1.3 }} busy={busy} onPress={add} />
              </View>
            </Card>
          ) : (
            <Btn title="＋ Add factory" kind="ghost" onPress={() => setAdding(true)} />
          )}
        </Section>
      ) : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  intro: { fontSize: 14, color: C.muted, lineHeight: 20, marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { fontSize: 26 },
  name: { fontSize: 17, fontWeight: '800', color: C.ink },
  phone: { fontSize: 13, color: C.muted, marginTop: 2 },
  ar: { fontSize: 15, color: C.muted, marginTop: 1, writingDirection: 'rtl' },
  arrow: { fontSize: 26, color: C.grey, fontWeight: '300', marginLeft: 4 },
});
