// 📥 Warehouse arrivals: goods from a factory to the warehouse, NO client order, no prices.
// The worker (and the owner / supervisor) record and edit them any time. The accountant only looks.
// Used by the worker, owner and accountant screens: `base` is the route of the list ("/arrivals"...).
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { cachedBranches, cachedFactories, deleteArrival, fetchArrival, fetchArrivals, fetchBranches, fetchFactories, saveArrival, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ask, say } from '@/lib/dialog';
import { when } from '@/lib/format';
import { getLang, t, tn } from '@/lib/i18n';
import { pickPhotos } from '@/lib/photos';
import { norm } from '@/lib/search';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { ownerLike, type ArrivalDraftItem, type Factory, type StockArrival } from '@/lib/types';
import { FactoryField } from './FactoryPicker';
import { BranchTag } from './order-bits';
import { Banner, Btn, Card, Chips, Empty, Field, Loading, Photo, usePhotoUrls } from './ui';

export function useCanWriteArrivals() {
  const role = useAuth().profile?.role;
  return role === 'worker' || ownerLike(role);
}
const factoryName = (f?: { name: string; name_ar: string | null } | null) =>
  f ? (getLang() === 'ar' ? f.name_ar || f.name : f.name) : t('Factory removed');
const pieces = (a: StockArrival) => (a.items ?? []).reduce((n, i) => n + i.qty, 0);
const newKey = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ---------------- the list ----------------
export function ArrivalsList({ base, factoryId }: { base: string; factoryId?: string }) {
  const router = useRouter();
  const canWrite = useCanWriteArrivals();
  const live = useLive(() => fetchArrivals(factoryId), [factoryId], `arrivals-${factoryId ?? 'all'}`, 'stock_arrivals');
  const [q, setQ] = useState('');
  const isEmployee = useAuth().profile?.role === 'employee';
  const [branch, setBranch] = useState('all');
  const list = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    const all = (live.data ?? []).filter((a) => branch === 'all' || a.branch_id === branch);
    if (!words.length) return all;
    return all.filter((a) => {
      const h = norm(
        [a.arrival_no, a.notes, a.factory?.name, a.factory?.name_ar, a.who?.full_name, ...(a.items ?? []).flatMap((i) => [i.name, i.color, i.dimensions, i.notes])]
          .filter(Boolean)
          .join(' '),
      );
      return words.every((w) => h.includes(w));
    });
  }, [live.data, q, branch]);

  return (
    <FlatList
      data={list}
      keyExtractor={(a) => a.id}
      contentContainerStyle={{ padding: 16, paddingBottom: 50 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 12 }}>
          <Text style={st.sub}>
            {isEmployee
              ? t('Goods that came to the warehouse for your branch, not for a client order.')
              : t('Goods that came from a factory to the warehouse, not for a client order. No prices here.')}
          </Text>
          {canWrite ? <Btn title={t('➕ New arrival')} big onPress={() => router.push(`${base}/new` as never)} /> : null}
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={t('🔎 Search: product, color, factory, IN-number...')}
            placeholderTextColor="#A9A1A0"
            style={st.search}
            autoCorrect={false}
          />
          {!isEmployee ? (
            <Chips
              value={branch}
              onChange={setBranch}
              options={[{ value: 'all', label: t('All branches') }, ...cachedBranches().map((b) => ({ value: b.id, label: t(b.name) }))]}
            />
          ) : null}
          {live.error && !live.data ? <Banner tone="warn" text={friendlyError(live.error)} /> : null}
          {!live.data && !live.error ? <Loading /> : null}
        </View>
      }
      ListEmptyComponent={
        live.data ? <Empty title={q ? t('Nothing found') : t('No arrivals yet')} text={q ? undefined : t('When goods come to the warehouse without a client, record them here.')} /> : undefined
      }
      renderItem={({ item: a }) => <ArrivalCard a={a} onPress={() => router.push(`${base}/${a.id}` as never)} />}
    />
  );
}

function ArrivalCard({ a, onPress }: { a: StockArrival; onPress: () => void }) {
  const first = (a.items ?? []).flatMap((i) => i.photos).slice(0, 3);
  const urls = usePhotoUrls(first);
  const items = a.items ?? [];
  return (
    <Card onPress={onPress}>
      <View style={st.top}>
        <Text style={st.no}>{a.arrival_no}</Text>
        <Text style={st.time}>{when(a.received_at)}</Text>
      </View>
      <View style={[st.top, { justifyContent: 'flex-start', marginTop: 4 }]}>
        <Text style={[st.factory, { marginTop: 0, flexShrink: 1 }]}>🏭 {factoryName(a.factory)}</Text>
        {a.branch_id ? <BranchTag id={a.branch_id} name={a.branch?.name} /> : null}
      </View>
      <Text style={st.items} numberOfLines={2}>
        {items.map((i) => `${i.name.split('\n')[0]} × ${i.qty}`).join(' · ')}
      </Text>
      <View style={[st.top, { marginTop: 8 }]}>
        <Text style={st.meta}>
          {tn(pieces(a), '📦 1 piece', '📦 {0} pieces')} · {t('by {0}', [a.who?.full_name ?? '—'])}
        </Text>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {first.map((p) => (
            <Photo key={p} uri={urls[p]} cacheKey={p} size={34} />
          ))}
        </View>
      </View>
    </Card>
  );
}

// ---------------- one arrival: view, or the form (new / edit) ----------------
export function ArrivalScreen({ id, base }: { id: string; base: string }) {
  const router = useRouter();
  const canWrite = useCanWriteArrivals();
  const isNew = id === 'new';
  const live = useLive(() => (isNew ? Promise.resolve(null) : fetchArrival(id)), [id], `arrival-${id}`, 'stock_arrivals');
  const [editing, setEditing] = useState(false);

  if (isNew) return <ArrivalForm onDone={(newId) => router.replace(`${base}/${newId}` as never)} />;
  if (live.error && !live.data) return <Banner tone="error" text={friendlyError(live.error)} />;
  const a = live.data;
  if (!a) return <Loading />;
  if (editing) return <ArrivalForm initial={a} onDone={() => (setEditing(false), void live.reload())} onCancel={() => setEditing(false)} />;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 50 }} contentInsetAdjustmentBehavior="automatic">
      <Card>
        <View style={st.top}>
          <Text style={[st.no, { fontSize: 22 }]}>{a.arrival_no}</Text>
          <Text style={st.badge}>{t('📥 Warehouse')}</Text>
        </View>
        <Text style={[st.factory, { fontSize: 17 }]}>🏭 {factoryName(a.factory)}</Text>
        <View style={{ flexDirection: 'row', marginTop: 6 }}>
          {a.branch_id ? <BranchTag id={a.branch_id} name={a.branch?.name} /> : <Text style={[st.meta, { color: C.danger }]}>{t('No branch chosen')}</Text>}
        </View>
        <Text style={st.meta}>{t('Received {0} by {1}', [when(a.received_at), a.who?.full_name ?? '—'])}</Text>
        {a.edited_at ? <Text style={st.meta}>{t('✏️ Edited {0} by {1}', [when(a.edited_at), a.editor?.full_name ?? '—'])}</Text> : null}
        <Text style={[st.meta, { marginTop: 6, color: C.ink, fontWeight: '700' }]}>
          {tn((a.items ?? []).length, '1 product', '{0} products')} · {tn(pieces(a), '1 piece', '{0} pieces')}
        </Text>
        {a.notes ? <Text style={st.notes}>📝 {a.notes}</Text> : null}
      </Card>

      {(a.items ?? []).map((i, k) => (
        <Card key={i.id}>
          <View style={st.top}>
            <Text style={st.itemName}>
              {k + 1}. {i.name}
            </Text>
            <Text style={st.qty}>× {i.qty}</Text>
          </View>
          {i.color ? <Text style={st.line}>{t('Color / fabric')}: {i.color}</Text> : null}
          {i.dimensions ? <Text style={st.line}>{t('Dimensions')}: {i.dimensions}</Text> : null}
          {i.notes ? <Text style={st.line}>📝 {i.notes}</Text> : null}
          {i.photos.length ? <ItemPhotos paths={i.photos} /> : null}
        </Card>
      ))}

      {canWrite ? (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Btn title={t('✏️ Edit')} kind="soft" onPress={() => setEditing(true)} />
          <Btn
            title={t('🗑 Delete this arrival')}
            kind="ghost"
            onPress={async () => {
              if (!(await ask(t('Delete {0}?', [a.arrival_no]), t('It disappears for everyone. This cannot be undone.'), t('Delete'), true))) return;
              try {
                await deleteArrival(a.id);
                router.back();
              } catch (e) {
                say(t('Could not delete'), friendlyError(e));
              }
            }}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

// a product's photos: tap one to see it big
function ItemPhotos({ paths }: { paths: string[] }) {
  const urls = usePhotoUrls(paths);
  const [zoom, setZoom] = useState<string | null>(null);
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 10 }}>
        {paths.map((p) => (
          <Photo key={p} uri={urls[p]} cacheKey={p} size={96} onPress={() => setZoom(p)} />
        ))}
      </ScrollView>
      <Modal visible={!!zoom} transparent animationType="fade" onRequestClose={() => setZoom(null)}>
        <Pressable style={st.zoomBg} onPress={() => setZoom(null)}>
          {zoom ? <Image source={{ uri: urls[zoom], cacheKey: zoom }} style={{ width: '100%', height: '80%' }} contentFit="contain" /> : null}
          <Text style={{ color: '#fff', marginTop: 12 }}>{t('Tap to close')}</Text>
        </Pressable>
      </Modal>
    </>
  );
}

const blankItem = (): ArrivalDraftItem => ({ key: newKey(), id: null, name: '', qty: '1', color: '', dimensions: '', notes: '', photos: [] });

function ArrivalForm({ initial, onDone, onCancel }: { initial?: StockArrival; onDone: (id: string) => void; onCancel?: () => void }) {
  const [factories, setFactories] = useState<Factory[]>(cachedFactories);
  useEffect(() => {
    fetchFactories()
      .then(setFactories)
      .catch(() => {});
  }, []);
  const [factoryId, setFactoryId] = useState(initial?.factory_id ?? '');
  const [branchId, setBranchId] = useState(initial?.branch_id ?? '');
  const [askBranch, setAskBranch] = useState(false);
  const [branches, setBranches] = useState(cachedBranches);
  useEffect(() => {
    fetchBranches()
      .then(setBranches)
      .catch(() => {});
  }, []);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [items, setItems] = useState<ArrivalDraftItem[]>(() =>
    initial?.items?.length
      ? initial.items.map((i) => ({
          key: i.id,
          id: i.id,
          name: i.name,
          qty: String(i.qty),
          color: i.color ?? '',
          dimensions: i.dimensions ?? '',
          notes: i.notes ?? '',
          photos: i.photos.map((path) => ({ path })),
        }))
      : [blankItem()],
  );
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const folder = useRef(initial?.id ?? newKey()).current;
  const urls = usePhotoUrls(items.flatMap((i) => i.photos.map((p) => p.path).filter((p): p is string => !!p)));

  const change = (key: string, patch: Partial<ArrivalDraftItem>) => setItems((l) => l.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  async function addPhotos(key: string, source: 'camera' | 'library') {
    setAdding(key);
    try {
      const uris = await pickPhotos(source);
      if (uris.length) setItems((l) => l.map((i) => (i.key === key ? { ...i, photos: [...i.photos, ...uris.map((localUri) => ({ localUri }))] } : i)));
    } finally {
      setAdding(null);
    }
  }

  async function save(chosenBranch = branchId) {
    setErr(null);
    if (!factories.some((f) => f.id === factoryId)) return setErr(t('Choose the factory it came from.'));
    const bad = items.findIndex((i) => !i.name.trim());
    if (bad >= 0) return setErr(t('Product {0} needs a name.', [bad + 1]));
    // required: who are these products for? (asked right before saving)
    if (!branches.some((b) => b.id === chosenBranch)) return setAskBranch(true);
    setBusy(true);
    try {
      const id = await saveArrival({ id: initial?.id ?? null, factoryId, branchId: chosenBranch, notes, items }, folder);
      onDone(id);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
      <Banner text={initial ? t('Editing {0}', [initial.arrival_no]) : t('📥 Goods that came to the warehouse without a client. No prices.')} />
      <FactoryField factories={factories} value={factoryId} onChange={setFactoryId} />

      {items.map((it, k) => (
        <View key={it.key} style={st.item}>
          <View style={st.top}>
            <Text style={st.itemHead}>{t('Product {0}', [k + 1])}</Text>
            {items.length > 1 ? (
              <Pressable onPress={() => setItems((l) => l.filter((x) => x.key !== it.key))} hitSlop={10}>
                <Text style={{ color: C.danger, fontWeight: '700' }}>{t('Remove')}</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field lines label={t('Name *')} value={it.name} onChangeText={(v) => change(it.key, { name: v })} placeholder={t('e.g. Bed Trend 160')} />
            </View>
            <View style={{ width: 80 }}>
              <Field label={t('Qty')} value={it.qty} onChangeText={(v) => change(it.key, { qty: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
            </View>
          </View>
          <Field lines label={t('Color / fabric')} value={it.color} onChangeText={(v) => change(it.key, { color: v })} placeholder={t('e.g. Beige velvet')} />
          <Field lines label={t('Dimensions')} value={it.dimensions} onChangeText={(v) => change(it.key, { dimensions: v })} placeholder={t('e.g. 240 × 95 × 85 cm')} />
          <Field label={t('Notes')} value={it.notes} onChangeText={(v) => change(it.key, { notes: v })} multiline placeholder={t('e.g. one leg scratched')} />
          <Text style={st.smallLabel}>{t('Photos')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
            {it.photos.map((p, n) => (
              <View key={`${p.path ?? p.localUri ?? ''}-${n}`}>
                <Photo uri={p.localUri ?? (p.path ? urls[p.path] : undefined)} cacheKey={p.path} size={80} />
                <Pressable style={st.x} onPress={() => change(it.key, { photos: it.photos.filter((_, j) => j !== n) })} hitSlop={8}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>✕</Text>
                </Pressable>
              </View>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <Btn title={t('📷 Camera')} kind="soft" busy={adding === it.key} onPress={() => addPhotos(it.key, 'camera')} style={{ flex: 1 }} />
            <Btn title={t('🖼️ Gallery')} kind="soft" busy={adding === it.key} onPress={() => addPhotos(it.key, 'library')} style={{ flex: 1 }} />
          </View>
        </View>
      ))}
      <Btn title={t('➕ Add another product')} kind="ghost" onPress={() => setItems((l) => [...l, blankItem()])} />

      <View style={{ marginTop: 16 }}>
        <Field label={t('Notes about this delivery')} value={notes} onChangeText={setNotes} multiline placeholder={t('e.g. came with the big truck, 2 boxes')} />
      </View>
      {branchId ? (
        <View style={{ marginBottom: 12 }}>
          <Text style={st.smallLabel}>{t('🏬 For which branch? *')}</Text>
          <Chips value={branchId} onChange={setBranchId} options={branches.map((b) => ({ value: b.id, label: t(b.name) }))} />
        </View>
      ) : null}
      {err ? <Banner tone="error" text={err} /> : null}
      <Btn title={initial ? t('Save changes') : t('✓ Save arrival')} big busy={busy} onPress={() => save()} style={{ marginTop: 6 }} />
      <Modal visible={askBranch} transparent animationType="fade" onRequestClose={() => setAskBranch(false)}>
        <Pressable style={st.askBg} onPress={() => setAskBranch(false)}>
          <Pressable style={st.askBox} onPress={() => {}}>
            <Text style={st.askTitle}>{t('🏬 Who are these products for?')}</Text>
            <Text style={st.askSub}>{t('Required: choose the branch before saving.')}</Text>
            {branches.map((b) => (
              <Btn
                key={b.id}
                title={t(b.name)}
                kind="soft"
                big
                style={{ marginTop: 10 }}
                onPress={() => {
                  setBranchId(b.id);
                  setAskBranch(false);
                  void save(b.id);
                }}
              />
            ))}
            <Btn title={t('Cancel')} kind="ghost" style={{ marginTop: 14 }} onPress={() => setAskBranch(false)} />
          </Pressable>
        </Pressable>
      </Modal>
      {onCancel ? <Btn title={t('Cancel')} kind="ghost" onPress={onCancel} style={{ marginTop: 10 }} /> : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  sub: { fontSize: 14, color: C.muted, lineHeight: 20 },
  search: { borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, backgroundColor: C.white, color: C.ink },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  no: { fontSize: 17, fontWeight: '800', color: C.wine },
  time: { fontSize: 12, color: C.muted },
  factory: { fontSize: 15, fontWeight: '700', color: C.ink, marginTop: 4 },
  items: { fontSize: 14, color: C.muted, marginTop: 4, lineHeight: 20 },
  meta: { fontSize: 13, color: C.muted, marginTop: 3 },
  badge: { fontSize: 12, fontWeight: '800', color: '#1E5FA8', backgroundColor: '#E6F0FB', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  notes: { fontSize: 15, color: C.ink, marginTop: 10, lineHeight: 21 },
  itemName: { fontSize: 16, fontWeight: '800', color: C.ink, flex: 1 },
  qty: { fontSize: 16, fontWeight: '800', color: C.wine },
  line: { fontSize: 14, color: C.muted, marginTop: 4 },
  item: { borderWidth: 1, borderColor: C.line, borderRadius: R.lg, padding: 14, marginBottom: 12, backgroundColor: '#FFFDFC' },
  itemHead: { fontSize: 15, fontWeight: '800', color: C.wine, marginBottom: 8 },
  smallLabel: { fontSize: 13, fontWeight: '700', color: C.muted, marginTop: 4 },
  askBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  askBox: { width: '100%', maxWidth: 420, backgroundColor: C.white, borderRadius: R.lg, padding: 20 },
  askTitle: { fontSize: 19, fontWeight: '800', color: C.ink, textAlign: 'center' },
  askSub: { fontSize: 14, color: C.muted, textAlign: 'center', marginTop: 6 },
  zoomBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: 12 },
  x: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center' },
});
