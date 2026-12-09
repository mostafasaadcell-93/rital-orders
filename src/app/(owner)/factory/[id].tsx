// One factory: history of every PDF sent to it + re-print (owner can rename / remove it)
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchTag } from '@/components/order-bits';
import { Banner, Btn, Card, Empty, Field, Loading, Section } from '@/components/ui';
import { fetchFactories, fetchFactorySends, fetchOrder, fetchPayments, fetchPrivate, updateFactory } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ask, say } from '@/lib/dialog';
import { when } from '@/lib/format';
import { shareOrderPdf } from '@/lib/pdf';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Factory, FactorySend } from '@/lib/types';

export default function FactoryPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isOwner = useAuth().profile?.role === 'owner';
  const [factory, setFactory] = useState<Factory | null>(null);
  const [sends, setSends] = useState<FactorySend[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [nameAr, setNameAr] = useState('');

  const load = useCallback(async () => {
    try {
      const [all, s] = await Promise.all([fetchFactories(), fetchFactorySends(id)]);
      const f = all.find((x) => x.id === id) ?? null;
      setFactory(f);
      setSends(s);
      setErr(f ? null : 'This factory no longer exists.');
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function reprint(s: FactorySend) {
    if (!factory) return;
    setBusy(s.id);
    try {
      const [o, p, pays] = await Promise.all([fetchOrder(s.order_id), fetchPrivate(s.order_id), fetchPayments(s.order_id)]);
      if (!o) return say('Order deleted', 'This order no longer exists.');
      const still = s.item_ids.filter((iid) => (o.items ?? []).some((i) => i.id === iid));
      if (!still.length) return say('Products removed', 'These products were removed from the order.');
      await shareOrderPdf(o, p, pays, { factory: { name: factory.name, nameAr: factory.name_ar, itemIds: still } });
    } catch (e) {
      say('Could not make the PDF', friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit() {
    if (!factory || name.trim().length < 2) return;
    setBusy('edit');
    try {
      await updateFactory(factory.id, { name: name.trim(), name_ar: nameAr.trim() || null, phone: phone.trim() || null });
      setEditing(false);
      await load();
    } catch (e) {
      say('Could not save', friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!factory) return;
    if (!(await ask(`Remove ${factory.name}?`, 'It disappears from the list. Its PDF history is kept.', 'Remove', true))) return;
    try {
      await updateFactory(factory.id, { active: false });
      router.back();
    } catch (e) {
      say('Could not remove', friendlyError(e));
    }
  }

  if (err && !factory) return <Banner tone="error" text={err} />;
  if (!factory || !sends) return <Loading />;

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
      <Stack.Screen options={{ title: factory.name }} />
      {factory.name_ar ? <Text style={st.ar}>{factory.name_ar}</Text> : null}
      {factory.phone ? <Text style={st.phone}>📞 {factory.phone}</Text> : null}

      <Section title={`PDF history (${sends.length})`}>
        {!sends.length ? <Empty title="Nothing sent yet" text="Open an order → 🏭 PDF factory → choose this factory." /> : null}
        {sends.map((s) => {
          const names = (s.order?.items ?? []).filter((i) => s.item_ids.includes(i.id)).map((i) => i.name.split('\n')[0]);
          return (
            <Card key={s.id}>
              <View style={st.top}>
                <Text style={st.no}>{s.order?.order_no ?? 'Deleted order'}</Text>
                {s.order ? <BranchTag id={s.order.branch_id} name={s.order.branch?.name} /> : null}
              </View>
              {s.order ? <Text style={st.client}>{s.order.client_name}</Text> : null}
              <View style={{ marginTop: 6 }}>
                {names.length ? (
                  names.map((n, k) => (
                    <Text key={k} style={st.product}>
                      • {n}
                    </Text>
                  ))
                ) : (
                  <Text style={st.meta}>{s.item_ids.length} product(s), since removed from the order</Text>
                )}
              </View>
              <Text style={st.meta}>
                {when(s.created_at)}
                {s.who?.full_name ? ` · by ${s.who.full_name}` : ''}
              </Text>
              {s.order ? (
                <View style={st.btns}>
                  <Btn title="📄 Re-print" kind="soft" style={{ flex: 1 }} busy={busy === s.id} onPress={() => reprint(s)} />
                  <Btn title="Open order" kind="ghost" style={{ flex: 1 }} onPress={() => router.push(`/order/${s.order_id}`)} />
                </View>
              ) : null}
            </Card>
          );
        })}
      </Section>

      {isOwner ? (
        <Section title="Factory details">
          {editing ? (
            <Card>
              <Field label="Name (English)" value={name} onChangeText={setName} />
              <Field label="Name (Arabic)" value={nameAr} onChangeText={setNameAr} style={{ textAlign: 'right' }} />
              <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
              <View style={st.btns}>
                <Btn title="Cancel" kind="ghost" style={{ flex: 1 }} onPress={() => setEditing(false)} />
                <Btn title="Save" style={{ flex: 1 }} busy={busy === 'edit'} onPress={saveEdit} />
              </View>
            </Card>
          ) : (
            <View style={st.btns}>
              <Btn
                title="Edit name / phone"
                kind="ghost"
                style={{ flex: 1 }}
                onPress={() => {
                  setName(factory.name);
                  setPhone(factory.phone ?? '');
                  setNameAr(factory.name_ar ?? '');
                  setEditing(true);
                }}
              />
              <Btn title="Remove" kind="ghost" style={{ flex: 0.7 }} onPress={remove} />
            </View>
          )}
        </Section>
      ) : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  phone: { fontSize: 15, color: C.muted, marginBottom: 14 },
  ar: { fontSize: 20, fontWeight: '700', color: C.ink, marginBottom: 8, writingDirection: 'rtl', textAlign: 'right' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  no: { fontWeight: '800', color: C.wine, fontSize: 15 },
  client: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  product: { fontSize: 14, color: C.ink, lineHeight: 20 },
  meta: { fontSize: 12, color: C.muted, marginTop: 8 },
  btns: { flexDirection: 'row', gap: 10, marginTop: 12 },
});
