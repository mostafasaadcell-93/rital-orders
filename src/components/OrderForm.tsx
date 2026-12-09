import * as Crypto from 'expo-crypto';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { cachedFactories, fetchFactories } from '@/lib/api';
import { money, num } from '@/lib/format';
import { pickPhotos } from '@/lib/photos';
import { C, R } from '@/lib/theme';
import type { DraftItem, DraftOrder, Factory } from '@/lib/types';
import { FactoryField } from './FactoryPicker';
import { Banner, Btn, Chips, Field, Photo, Section, usePhotoUrls } from './ui';
import { say } from '@/lib/dialog';

export const newItem = (): DraftItem => ({
  id: Crypto.randomUUID(),
  name: '',
  code: '',
  color: '',
  dimensions: '',
  custom_notes: '',
  qty: '1',
  unit_price: '',
  factory_id: '',
  photos: [],
});

export const newDraft = (branchId: string): DraftOrder => ({
  id: Crypto.randomUUID(),
  isNew: true,
  branch_id: branchId,
  client_name: '',
  client_phone: '',
  client_address: '',
  title: '',
  notes: '',
  owner_notes: '',
  delivery_date: '',
  payment_method: '',
  discount: '',
  delivery_fee: '',
  deposit: '',
  items: [newItem()],
  removedPhotos: [],
});

const PAYMENTS = ['Cash', 'Whish', 'OMT', 'Card', 'Bank transfer'];

function plusDays(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type Props = {
  initial: DraftOrder;
  autosaveKey: string; // unfinished typing is kept here, so nothing is lost if the app closes
  branchName: string;
  onSave: (d: DraftOrder) => void;
};

export function OrderForm({ initial, autosaveKey, branchName, onSave }: Props) {
  const [d, setD] = useState<DraftOrder>(initial);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [factories, setFactories] = useState<Factory[]>(cachedFactories);
  useEffect(() => {
    fetchFactories()
      .then(setFactories)
      .catch(() => {}); // offline: the cached list is used
  }, []);
  const saved = useRef(false);

  // autosave every change (half a second after typing stops)
  useEffect(() => {
    if (saved.current) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(autosaveKey, JSON.stringify(d));
      } catch {
        // storage full (web): skip the autosave, the form itself keeps working
      }
    }, 500);
    return () => clearTimeout(t);
  }, [d, autosaveKey]);

  const set = <K extends keyof DraftOrder>(k: K, v: DraftOrder[K]) => setD((x) => ({ ...x, [k]: v }));
  const setItem = (id: string, patch: Partial<DraftItem>) =>
    setD((x) => ({ ...x, items: x.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));

  const t = useMemo(() => {
    const subtotal = d.items.reduce((s, it) => s + Math.max(1, num(it.qty)) * num(it.unit_price), 0);
    const total = subtotal - num(d.discount) + num(d.delivery_fee);
    return { subtotal, total, balance: total - num(d.deposit) };
  }, [d]);

  async function addPhotos(itemId: string, source: 'camera' | 'library') {
    setAdding(itemId);
    try {
      const uris = await pickPhotos(source);
      if (uris.length)
        setD((x) => ({
          ...x,
          items: x.items.map((it) => (it.id === itemId ? { ...it, photos: [...it.photos, ...uris.map((u) => ({ localUri: u }))] } : it)),
        }));
    } catch (e) {
      say('Photo', (e as Error).message);
    } finally {
      setAdding(null);
    }
  }

  function removePhoto(itemId: string, index: number) {
    setD((x) => {
      const item = x.items.find((i) => i.id === itemId)!;
      const ph = item.photos[index];
      return {
        ...x,
        removedPhotos: ph.path ? [...x.removedPhotos, ph.path] : x.removedPhotos,
        items: x.items.map((it) => (it.id === itemId ? { ...it, photos: it.photos.filter((_, i) => i !== index) } : it)),
      };
    });
  }

  function removeItem(itemId: string) {
    setD((x) => {
      const item = x.items.find((i) => i.id === itemId)!;
      return {
        ...x,
        removedPhotos: [...x.removedPhotos, ...item.photos.map((p) => p.path).filter((p): p is string => !!p)],
        items: x.items.filter((i) => i.id !== itemId),
      };
    });
  }

  function submit() {
    if (!d.client_name.trim()) return fail('Enter the client name.');
    if (!d.items.length) return fail('Add at least one item.');
    const unnamed = d.items.findIndex((i) => !i.name.trim());
    if (unnamed >= 0) return fail(`Item ${unnamed + 1} needs a name.`);
    const noFactory = d.items.findIndex((i) => !factories.some((f) => f.id === i.factory_id));
    if (noFactory >= 0) return fail(`Choose the source factory of item ${noFactory + 1}.`);
    if (d.delivery_date && !/^\d{4}-\d{2}-\d{2}$/.test(d.delivery_date)) return fail('Delivery date must look like 2026-12-15.');
    saved.current = true;
    localStorage.removeItem(autosaveKey);
    onSave(d);
  }
  function fail(m: string) {
    setErr(m);
    say('Almost there', m);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Banner text={`📍 ${branchName}   ·   🔒 = only you see it. Workers never see prices, phone or address.`} />

        <Section title="Client">
          <Field label="Client name *" value={d.client_name} onChangeText={(v) => set('client_name', v)} placeholder="Full name" />
          <Field label="🔒 Phone" value={d.client_phone} onChangeText={(v) => set('client_phone', v)} keyboardType="phone-pad" placeholder="+961 ..." />
          <Field lines label="🔒 Address" value={d.client_address} onChangeText={(v) => set('client_address', v)} placeholder="Area, street, building" />
        </Section>

        <Section title="Order">
          <Field
            label="Notes for the stock team"
            value={d.notes}
            onChangeText={(v) => set('notes', v)}
            multiline
            placeholder="Anything the worker should know when packaging"
            hint="Only the team sees this. It is not printed on the client PDF."
          />
          <Field label="Delivery date" value={d.delivery_date} onChangeText={(v) => set('delivery_date', v)} placeholder="YYYY-MM-DD" />
          <Chips
            value={'' as string}
            onChange={(v) => set('delivery_date', v)}
            options={[
              { value: plusDays(7), label: '+1 week' },
              { value: plusDays(14), label: '+2 weeks' },
              { value: plusDays(30), label: '+1 month' },
            ]}
          />
        </Section>

        <Section title={`Items (${d.items.length})`}>
          {d.items.map((it, i) => (
            <ItemEditor
              key={it.id}
              index={i}
              item={it}
              factories={factories}
              busy={adding === it.id}
              onChange={(p) => setItem(it.id, p)}
              onRemove={d.items.length > 1 ? () => removeItem(it.id) : undefined}
              onAddPhotos={(src) => addPhotos(it.id, src)}
              onRemovePhoto={(k) => removePhoto(it.id, k)}
            />
          ))}
          <Btn title="+ Add another item" kind="ghost" onPress={() => set('items', [...d.items, newItem()])} />
        </Section>

        <Section title="🔒 Payment">
          <View style={st.row3}>
            <View style={{ flex: 1 }}>
              <Field label="Discount $" value={d.discount} onChangeText={(v) => set('discount', v)} keyboardType="decimal-pad" placeholder="0" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Delivery $" value={d.delivery_fee} onChangeText={(v) => set('delivery_fee', v)} keyboardType="decimal-pad" placeholder="0" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Deposit $" value={d.deposit} onChangeText={(v) => set('deposit', v)} keyboardType="decimal-pad" placeholder="0" />
            </View>
          </View>
          <Text style={st.smallLabel}>Payment method</Text>
          <Chips value={d.payment_method} onChange={(v) => set('payment_method', v)} options={PAYMENTS.map((p) => ({ value: p, label: p }))} />
          <View style={st.totals}>
            <Line k="Subtotal" v={money(t.subtotal)} />
            {num(d.discount) ? <Line k="Discount" v={'-' + money(num(d.discount))} /> : null}
            {num(d.delivery_fee) ? <Line k="Delivery" v={money(num(d.delivery_fee))} /> : null}
            <Line k="Total" v={money(t.total)} big />
            <Line k="Deposit" v={money(num(d.deposit))} />
            <Line k="Balance due" v={money(t.balance)} due />
          </View>
          <Field label="🔒 Private notes" value={d.owner_notes} onChangeText={(v) => set('owner_notes', v)} multiline placeholder="Only you see this" />
        </Section>

        {err ? <Banner tone="error" text={err} /> : null}
        <Btn title={d.isNew ? 'Save order' : 'Save changes'} big onPress={submit} />
        <Text style={st.after}>Saved on this phone instantly, uploaded as soon as there is internet.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ItemEditor({
  index,
  item,
  factories,
  busy,
  onChange,
  onRemove,
  onAddPhotos,
  onRemovePhoto,
}: {
  index: number;
  item: DraftItem;
  factories: Factory[];
  busy: boolean;
  onChange: (p: Partial<DraftItem>) => void;
  onRemove?: () => void;
  onAddPhotos: (src: 'camera' | 'library') => void;
  onRemovePhoto: (i: number) => void;
}) {
  const uploaded = item.photos.map((p) => p.path).filter((p): p is string => !!p);
  const urls = usePhotoUrls(uploaded);
  return (
    <View style={st.item}>
      <View style={st.itemHead}>
        <Text style={st.itemTitle}>Item {index + 1}</Text>
        {onRemove ? (
          <Pressable onPress={onRemove} hitSlop={10}>
            <Text style={{ color: C.danger, fontWeight: '700' }}>Remove</Text>
          </Pressable>
        ) : null}
      </View>
      <Field lines label="Name *" value={item.name} onChangeText={(v) => onChange({ name: v })} placeholder="e.g. Perla Salon" />
      <FactoryField factories={factories} value={item.factory_id} onChange={(id) => onChange({ factory_id: id })} />
      <View style={st.row3}>
        <View style={{ flex: 1.3 }}>
          <Field label="Code" value={item.code} onChangeText={(v) => onChange({ code: v })} autoCapitalize="characters" placeholder="RF-SL-01" />
        </View>
        <View style={{ flex: 0.7 }}>
          <Field label="Qty" value={item.qty} onChangeText={(v) => onChange({ qty: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="🔒 Unit $" value={item.unit_price} onChangeText={(v) => onChange({ unit_price: v })} keyboardType="decimal-pad" placeholder="0" />
        </View>
      </View>
      <Field lines label="Color / fabric" value={item.color} onChangeText={(v) => onChange({ color: v })} placeholder="e.g. Beige velvet" />
      <Field lines label="Dimensions" value={item.dimensions} onChangeText={(v) => onChange({ dimensions: v })} placeholder="e.g. 240 × 95 × 85 cm" />
      <Field
        label="Special edit for this client"
        value={item.custom_notes}
        onChangeText={(v) => onChange({ custom_notes: v })}
        multiline
        placeholder="e.g. make it 20 cm shorter, gold legs instead of black"
      />
      <Text style={st.smallLabel}>Photos</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
        {item.photos.map((p, k) => (
          <View key={`${p.path ?? p.localUri ?? ''}-${k}`}>
            <Photo uri={p.localUri ?? (p.path ? urls[p.path] : undefined)} cacheKey={p.path} size={80} />
            <Pressable style={st.x} onPress={() => onRemovePhoto(k)} hitSlop={8}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>✕</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
      <View style={[st.row3, { marginTop: 8 }]}>
        <Btn title="📷 Camera" kind="soft" busy={busy} onPress={() => onAddPhotos('camera')} style={{ flex: 1 }} />
        <Btn title="🖼️ Gallery" kind="soft" busy={busy} onPress={() => onAddPhotos('library')} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

function Line({ k, v, big, due }: { k: string; v: string; big?: boolean; due?: boolean }) {
  return (
    <View style={[st.line, big && st.lineBig, due && st.lineDue]}>
      <Text style={[st.lineK, (big || due) && { fontWeight: '800', color: due ? C.wine : C.ink }]}>{k}</Text>
      <Text style={[st.lineV, (big || due) && { fontWeight: '800', color: due ? C.wine : C.ink }]}>{v}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { padding: 16, paddingBottom: 60 },
  row3: { flexDirection: 'row', gap: 10 },
  item: { borderWidth: 1, borderColor: C.line, borderRadius: R.lg, padding: 14, marginBottom: 12, backgroundColor: '#FFFDFC' },
  itemHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  itemTitle: { fontWeight: '800', color: C.ink, fontSize: 16 },
  smallLabel: { fontSize: 13, fontWeight: '600', color: C.muted, marginBottom: 6, marginTop: 2 },
  x: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,.6)', alignItems: 'center', justifyContent: 'center' },
  totals: { backgroundColor: C.stone, borderRadius: R.md, padding: 14, marginVertical: 14 },
  line: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  lineBig: { borderTopWidth: 1.5, borderTopColor: C.ink, marginTop: 6, paddingTop: 8 },
  lineDue: { backgroundColor: C.wineSoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, marginTop: 4 },
  lineK: { color: C.muted, fontSize: 15 },
  lineV: { color: C.ink, fontSize: 15, fontWeight: '600' },
  after: { textAlign: 'center', color: C.muted, fontSize: 13, marginTop: 10 },
});
