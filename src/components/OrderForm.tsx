import * as Crypto from 'expo-crypto';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { dmyToIso, isoToDmy, maskDmy, money, num } from '@/lib/format';
import { pickPhotos } from '@/lib/photos';
import { C, R } from '@/lib/theme';
import type { DraftItem, DraftOrder } from '@/lib/types';
import { Banner, Btn, Chips, Field, Photo, Section, usePhotoUrls } from './ui';
import { say } from '@/lib/dialog';
import { t } from '@/lib/i18n';

export const newItem = (): DraftItem => ({
  id: Crypto.randomUUID(),
  name: '',
  code: '',
  color: '',
  dimensions: '',
  custom_notes: '',
  qty: '1',
  factory_id: '',
  photos: [],
});

export const newDraft = (branchId: string): DraftOrder => ({
  id: Crypto.randomUUID(),
  isNew: true,
  branch_id: branchId,
  client_name: '',
  client_phone: '',
  client_phone2: '',
  client_address: '',
  title: '',
  notes: '',
  owner_notes: '',
  delivery_date: '',
  factory_date: '',
  payment_method: '',
  discount: '',
  delivery_fee: '',
  deposit: '',
  items: [newItem()],
  removedPhotos: [],
});

// a date is fine when empty or a real day (stored YYYY-MM-DD); half-typed text is kept as typed
const dateOk = (v: string | undefined) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);

// day-month-year box: the dashes are typed for you, plus quick buttons
function DateField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (v: string) => void }) {
  const shown = /^\d{4}-\d{2}-\d{2}$/.test(value) ? isoToDmy(value) : value;
  return (
    <View>
      <Field
        label={label}
        hint={hint}
        value={shown}
        onChangeText={(v) => {
          const typed = maskDmy(v, shown);
          onChange(dmyToIso(typed) ?? typed);
        }}
        keyboardType="number-pad"
        maxLength={10}
        placeholder={t('DD-MM-YYYY')}
      />
      <Chips
        value={'' as string}
        onChange={(v) => onChange(v === 'clear' ? '' : v)}
        options={[
          { value: plusDays(7), label: t('+1 week') },
          { value: plusDays(14), label: t('+2 weeks') },
          { value: plusDays(30), label: t('+1 month') },
          ...(value ? [{ value: 'clear', label: t('✕ Clear') }] : []),
        ]}
      />
    </View>
  );
}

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
  moneyLocked?: boolean; // employees editing after creating: prices / money read only (0016)
  detailsLocked?: boolean; // employees with 💰 price access only: client / products / dates read only (0030)
  topNote?: ReactNode;
};

export function OrderForm({ initial, autosaveKey, branchName, onSave, moneyLocked, detailsLocked, topNote }: Props) {
  const [d, setD] = useState<DraftOrder>(initial);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const saved = useRef(false);

  // autosave every change (half a second after typing stops)
  useEffect(() => {
    if (saved.current) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(autosaveKey, JSON.stringify(d));
      } catch {
        // storage full (web): skip the autosave, the form itself keeps working
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [d, autosaveKey]);

  const set = <K extends keyof DraftOrder>(k: K, v: DraftOrder[K]) => setD((x) => ({ ...x, [k]: v }));
  const setItem = (id: string, patch: Partial<DraftItem>) =>
    setD((x) => ({ ...x, items: x.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));

  const tot = useMemo(() => {
    const subtotal = num(d.total ?? '');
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
      say(t('Photo'), (e as Error).message);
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
    if (!d.client_name.trim()) return fail(t('Enter the client name.'));
    if (!detailsLocked && !d.client_phone.trim()) return fail(t('Enter the client phone number (Phone 1).'));
    if (!d.items.length) return fail(t('Add at least one item.'));
    const unnamed = d.items.findIndex((i) => !i.name.trim());
    if (unnamed >= 0) return fail(t('Item {0} needs a name.', [unnamed + 1]));
    if (!(d.total ?? '').trim() && !moneyLocked) return fail(t('Enter the total price of the order.'));
    if (!moneyLocked && !(d.payment_method ?? '').trim()) return fail(t('Choose how the client paid: Cash, Whish, OMT, Card or Bank transfer.'));
    if (!dateOk(d.delivery_date)) return fail(t('Client delivery date: type day-month-year, like 15-12-2026.'));
    if (!dateOk(d.factory_date)) return fail(t('Factory delivery date: type day-month-year, like 15-12-2026.'));
    saved.current = true;
    localStorage.removeItem(autosaveKey);
    onSave(d);
  }
  function fail(m: string) {
    setErr(m);
    say(t('Almost there'), m);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        {topNote}
        <Banner text={t('📍 {0}   ·   🔒 = only you see it. Workers never see prices, phone or address.', [branchName])} />

        {detailsLocked ? <Banner tone="warn" text={t('🔒 The order details are locked: only the prices can be changed now. To change them, tap "✏️ Ask to edit the order".')} /> : null}
        <View pointerEvents={detailsLocked ? 'none' : 'auto'} style={detailsLocked ? { opacity: 0.45 } : undefined}>
        <Section title={t('Client')}>
          <Field label={t('Client name *')} value={d.client_name} onChangeText={(v) => set('client_name', v)} placeholder={t('Full name')} />
          <Field label={t('🔒 Phone 1 *')} value={d.client_phone} onChangeText={(v) => set('client_phone', v)} keyboardType="phone-pad" placeholder="+961 ..." />
          <Field label={t('🔒 Phone 2 (optional)')} value={d.client_phone2 ?? ''} onChangeText={(v) => set('client_phone2', v)} keyboardType="phone-pad" placeholder="+961 ..." />
          <Field lines label={t('🔒 Address')} value={d.client_address} onChangeText={(v) => set('client_address', v)} placeholder={t('Area, street, building')} />
        </Section>

        <Section title={t('Order')}>
          <Field
            label={t('Notes for the stock team')}
            value={d.notes}
            onChangeText={(v) => set('notes', v)}
            multiline
            placeholder={t('Anything the worker should know when packaging')}
            hint={t('Only the team sees this. It is not printed on the client PDF.')}
          />
          <DateField
            label={t('🚚 Client delivery date')}
            hint={t('When the client gets the order. Never printed on a PDF.')}
            value={d.delivery_date}
            onChange={(v) => set('delivery_date', v)}
          />
          <DateField
            label={t('🏭 Factory delivery date')}
            hint={t('When the factory brings it to the stock. Printed on the factory PDF only, never on the client PDF.')}
            value={d.factory_date ?? ''}
            onChange={(v) => set('factory_date', v)}
          />
        </Section>

        <Section title={t('Items ({0})', [d.items.length])}>
          {d.items.map((it, i) => (
            <ItemEditor
              key={it.id}
              index={i}
              item={it}
              busy={adding === it.id}
              onChange={(p) => setItem(it.id, p)}
              onRemove={d.items.length > 1 ? () => removeItem(it.id) : undefined}
              onAddPhotos={(src) => addPhotos(it.id, src)}
              onRemovePhoto={(k) => removePhoto(it.id, k)}
            />
          ))}
          <Btn title={t('+ Add another item')} kind="ghost" onPress={() => set('items', [...d.items, newItem()])} />
        </Section>

        </View>

        <Section title={t('🔒 Payment')}>
          {moneyLocked ? <Banner tone="warn" text={t('💰 Prices and money are locked. To change them, tap "💰 Ask to edit the price" and wait for the owner.')} /> : null}
          <Field
            label={t('💰 Total price of all the products $ *')}
            value={d.total ?? ''}
            onChangeText={(v) => set('total', v)}
            keyboardType="decimal-pad"
            placeholder="0"
            editable={!moneyLocked}
            style={moneyLocked ? st.locked : undefined}
          />
          <View style={st.row3}>
            <View style={{ flex: 1 }}>
              <Field label={t('Discount $')} value={d.discount} onChangeText={(v) => set('discount', v)} keyboardType="decimal-pad" placeholder="0" editable={!moneyLocked} style={moneyLocked ? st.locked : undefined} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label={t('Delivery $')} value={d.delivery_fee} onChangeText={(v) => set('delivery_fee', v)} keyboardType="decimal-pad" placeholder="0" editable={!moneyLocked} style={moneyLocked ? st.locked : undefined} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label={t('Deposit $')} value={d.deposit} onChangeText={(v) => set('deposit', v)} keyboardType="decimal-pad" placeholder="0" editable={!moneyLocked} style={moneyLocked ? st.locked : undefined} />
            </View>
          </View>
          <Text style={[st.smallLabel, !moneyLocked && !d.payment_method ? { color: C.wine } : null]}>{t('Payment method *')}</Text>
          <Chips value={d.payment_method} onChange={(v) => !moneyLocked && set('payment_method', v)} options={PAYMENTS.map((p) => ({ value: p, label: t(p) }))} />
          <View style={st.totals}>
            <Line k={t('Total price (all products)')} v={money(tot.subtotal)} />
            {num(d.discount) ? <Line k={t('Discount')} v={'-' + money(num(d.discount))} /> : null}
            {num(d.delivery_fee) ? <Line k={t('Delivery')} v={money(num(d.delivery_fee))} /> : null}
            <Line k={t('Total')} v={money(tot.total)} big />
            <Line k={t('Deposit')} v={money(num(d.deposit))} />
            <Line k={t('Balance due')} v={money(tot.balance)} due />
          </View>
          <Field label={t('🔒 Private notes')} value={d.owner_notes} onChangeText={(v) => set('owner_notes', v)} multiline placeholder={t('Only you see this')} />
        </Section>

        {err ? <Banner tone="error" text={err} /> : null}
        <Btn title={d.isNew ? t('Save order') : t('Save changes')} big onPress={submit} />
        <Text style={st.after}>{t('Saved on this phone instantly, uploaded as soon as there is internet.')}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ItemEditor({
  index,
  item,
  busy,
  onChange,
  onRemove,
  onAddPhotos,
  onRemovePhoto,
}: {
  index: number;
  item: DraftItem;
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
        <Text style={st.itemTitle}>{t('Item {0}', [index + 1])}</Text>
        {onRemove ? (
          <Pressable onPress={onRemove} hitSlop={10}>
            <Text style={{ color: C.danger, fontWeight: '700' }}>{t('Remove')}</Text>
          </Pressable>
        ) : null}
      </View>
      <Field lines label={t('Name *')} value={item.name} onChangeText={(v) => onChange({ name: v })} placeholder={t('e.g. Perla Salon')} />
      <View style={st.row3}>
        <View style={{ flex: 1.3 }}>
          <Field label={t('Code')} value={item.code} onChangeText={(v) => onChange({ code: v })} autoCapitalize="characters" placeholder={t('RF-SL-01')} />
        </View>
        <View style={{ flex: 0.7 }}>
          <Field label={t('Qty')} value={item.qty} onChangeText={(v) => onChange({ qty: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
        </View>
      </View>
      <Field lines label={t('Color / fabric')} value={item.color} onChangeText={(v) => onChange({ color: v })} placeholder={t('e.g. Beige velvet')} />
      <Field lines label={t('Dimensions')} value={item.dimensions} onChangeText={(v) => onChange({ dimensions: v })} placeholder={t('e.g. 240 × 95 × 85 cm')} />
      <Field
        label={t('Special edit for this client')}
        value={item.custom_notes}
        onChangeText={(v) => onChange({ custom_notes: v })}
        multiline
        placeholder={t('e.g. make it 20 cm shorter, gold legs instead of black')}
      />
      <Text style={st.smallLabel}>{t('Photos')}</Text>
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
        <Btn title={t('📷 Camera')} kind="soft" busy={busy} onPress={() => onAddPhotos('camera')} style={{ flex: 1 }} />
        <Btn title={t('🖼️ Gallery')} kind="soft" busy={busy} onPress={() => onAddPhotos('library')} style={{ flex: 1 }} />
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
  locked: { backgroundColor: '#F1EDEC', color: C.muted },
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
