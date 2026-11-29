import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, Btn, Card, Chips, Field, Loading } from '@/components/ui';
import { addPayment, computeMoney, fetchOrder, fetchPayments, fetchPrivate } from '@/lib/api';
import { money, num } from '@/lib/format';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Order } from '@/lib/types';

const METHODS = ['Cash', 'Whish', 'OMT', 'Card', 'Bank transfer'];

export default function RecordPayment() {
  const { id, full } = useLocalSearchParams<{ id: string; full?: string }>();
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [m, setM] = useState<ReturnType<typeof computeMoney> | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetchOrder(id), fetchPrivate(id), fetchPayments(id)])
      .then(([o, p, pays]) => {
        if (!o) return setErr('This order no longer exists.');
        const mm = computeMoney(o, p, pays);
        setOrder(o);
        setM(mm);
        if (full && mm.balance > 0) setAmount(String(mm.balance));
      })
      .catch((e) => setErr(friendlyError(e)));
  }, [id, full]);

  async function save() {
    const a = num(amount);
    if (a <= 0) return Alert.alert('Amount', 'Enter how much the client paid.');
    if (m && a > m.balance + 0.001) {
      const ok = await new Promise<boolean>((res) =>
        Alert.alert('More than the balance', `The balance is ${money(m.balance)}. Record ${money(a)} anyway?`, [
          { text: 'Cancel', style: 'cancel', onPress: () => res(false) },
          { text: 'Record', onPress: () => res(true) },
        ]),
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      await addPayment(id, Math.round(a * 100) / 100, method || null, note.trim() || null);
      router.back();
    } catch (e) {
      Alert.alert('Could not save', friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (err) return <Banner tone="error" text={err} />;
  if (!order || !m) return <Loading />;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={st.no}>{order.order_no}</Text>
          <Text style={st.client}>{order.client_name}</Text>
          <View style={st.grid}>
            <Cell k="Total" v={money(m.total)} />
            <Cell k="Paid so far" v={money(m.paid)} />
            <Cell k="Balance" v={money(m.balance)} wine />
          </View>
        </Card>
        <Field label="Amount paid now ($)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" autoFocus={!full} />
        {m.balance > 0 ? <Btn title={`Full balance: ${money(m.balance)}`} kind="soft" onPress={() => setAmount(String(m.balance))} style={{ marginBottom: 14 }} /> : null}
        <Text style={st.label}>Method</Text>
        <Chips value={method} onChange={setMethod} options={METHODS.map((x) => ({ value: x, label: x }))} />
        <View style={{ height: 14 }} />
        <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. paid on delivery" />
        <Btn title="Save payment" big busy={busy} onPress={save} />
        <Text style={st.hint}>🔒 Only you see payments. Needs internet.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Cell({ k, v, wine }: { k: string; v: string; wine?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={st.k}>{k}</Text>
      <Text style={[st.v, wine && { color: C.wine }]}>{v}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  no: { color: C.wine, fontWeight: '800' },
  client: { fontSize: 17, fontWeight: '800', color: C.ink, marginTop: 2 },
  grid: { flexDirection: 'row', marginTop: 12, gap: 8 },
  k: { fontSize: 12, color: C.muted },
  v: { fontSize: 16, fontWeight: '800', color: C.ink, marginTop: 2 },
  label: { fontSize: 13, fontWeight: '600', color: C.muted, marginBottom: 6 },
  hint: { textAlign: 'center', color: C.muted, fontSize: 13, marginTop: 10 },
});
