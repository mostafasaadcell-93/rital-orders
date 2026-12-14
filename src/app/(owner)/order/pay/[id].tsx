import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { EditAccessCard, useEditState } from '@/components/EditAccess';
import { Banner, Btn, Card, Chips, Field, Loading } from '@/components/ui';
import { addPayment, computeMoney, fetchOrder, fetchPayments, fetchPrivate } from '@/lib/api';
import { money, num } from '@/lib/format';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Order } from '@/lib/types';
import { ask, say } from '@/lib/dialog';
import { t } from '@/lib/i18n';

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
  const edit = useEditState(id);

  useEffect(() => {
    Promise.all([fetchOrder(id), fetchPrivate(id), fetchPayments(id)])
      .then(([o, p, pays]) => {
        if (!o) return setErr(t('This order no longer exists.'));
        const mm = computeMoney(o, p, pays);
        setOrder(o);
        setM(mm);
        if (full && mm.balance > 0) setAmount(String(mm.balance));
      })
      .catch((e) => setErr(friendlyError(e)));
  }, [id, full]);

  async function save() {
    const a = num(amount);
    if (a <= 0) return say(t('Amount'), t('Enter how much the client paid.'));
    if (m && a > m.balance + 0.001) {
      const ok = await ask(t('More than the balance'), t('The balance is {0}. Record {1} anyway?', [money(m.balance), money(a)]), t('Record'));
      if (!ok) return;
    }
    setBusy(true);
    try {
      await addPayment(id, Math.round(a * 100) / 100, method || null, note.trim() || null);
      router.back();
    } catch (e) {
      say(t('Could not save'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (err) return <Banner tone="error" text={err} />;
  if (!order || !m || edit.loading) return <Loading />;
  // recording a payment: any employee of the branch, no permission (0030). Only the old database needs access.
  if (edit.isEmployee && !edit.canMoney && edit.state && edit.state.price_until === undefined)
    return (
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Banner tone="warn" text={t('🔒 Recording a payment needs 💰 price access from the owner.')} />
        <EditAccessCard edit={edit} />
      </ScrollView>
    );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={st.no}>{order.order_no}</Text>
          <Text style={st.client}>{order.client_name}</Text>
          <View style={st.grid}>
            <Cell k={t('Total')} v={money(m.total)} />
            <Cell k={t('Paid so far')} v={money(m.paid)} />
            <Cell k={t('Balance')} v={money(m.balance)} wine />
          </View>
        </Card>
        <Field label={t('Amount paid now ($)')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" autoFocus={!full} />
        {m.balance > 0 ? <Btn title={t('Full balance: {0}', [money(m.balance)])} kind="soft" onPress={() => setAmount(String(m.balance))} style={{ marginBottom: 14 }} /> : null}
        <Text style={st.label}>{t('Method')}</Text>
        <Chips value={method} onChange={setMethod} options={METHODS.map((x) => ({ value: x, label: t(x) }))} />
        <View style={{ height: 14 }} />
        <Field label={t('Note (optional)')} value={note} onChangeText={setNote} placeholder={t('e.g. paid on delivery')} />
        <Btn title={t('Save payment')} big busy={busy} onPress={save} />
        <Text style={st.hint}>{t('🔒 Only you see payments. Needs internet.')}</Text>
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
