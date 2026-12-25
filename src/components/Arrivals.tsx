// 📥 Warehouse arrivals: goods from a factory to the warehouse, NO client order, no prices.
// The worker (and the owner / supervisor) record and edit them any time. The accountant only looks.
// Since 0028 an arrival says nothing about where it goes: its products wait as 🟡 Available until someone
// presses ➡️ Send out (to a showroom, or to a client order). Owner / supervisor / worker can undo a send-out.
// Used by the worker, owner and accountant screens: `base` is the route of the list ("/arrivals"...).
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { cachedBranches, cachedFactories, deleteArrival, fetchArrival, fetchArrivals, fetchAvailable, fetchBranches, fetchFactories, fetchSendTargets, leftOf, saveArrival, sendStock, undoStockMove, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ask, say } from '@/lib/dialog';
import { when } from '@/lib/format';
import { getLang, t, tn } from '@/lib/i18n';
import { pickPhotos } from '@/lib/photos';
import { norm } from '@/lib/search';
import { friendlyError } from '@/lib/supabase';
import { GALLERIES, galleryName } from '@/lib/galleries';
import { C, R } from '@/lib/theme';
import { ownerLike, type ArrivalDraftItem, type AvailableItem, type Branch, type PaidBy, type Factory, type SendTarget, type StockArrival, type StockArrivalItem, type StockMove } from '@/lib/types';
import { FactoryField } from './FactoryPicker';
import { DayChip, SortChip, dayOfIso, sortByDate, useSortDir } from './DayFilter';
import { BranchTag } from './order-bits';
import { DriverConfirm } from './DriverPicker';
import { Banner, Btn, Card, Chips, Empty, Field, Loading, Photo, usePhotoUrls } from './ui';

export function useCanWriteArrivals() {
  const role = useAuth().profile?.role;
  return role === 'worker' || ownerLike(role);
}
const factoryName = (f?: { name: string; name_ar: string | null } | null) =>
  f ? (getLang() === 'ar' ? f.name_ar || f.name : f.name) : t('Factory removed');
const pieces = (a: StockArrival) => (a.items ?? []).reduce((n, i) => n + i.qty, 0);
const piecesLeft = (a: StockArrival) => (a.items ?? []).reduce((n, i) => n + leftOf(i), 0);
// ➡️ who can send stock out: owner / supervisor / worker, and employees (their own branch)
export function useCanSendStock() {
  const role = useAuth().profile?.role;
  return role === 'worker' || role === 'employee' || ownerLike(role);
}
// ↩️ who can undo a send-out
function useCanUndoMove() {
  const role = useAuth().profile?.role;
  return role === 'worker' || ownerLike(role);
}
// 💳 who paid (a label only; Send out still goes to any showroom or client)
const PAYERS: { value: PaidBy; label: () => string }[] = [
  { value: 'damour', label: () => t('Rital Damour') },
  { value: 'aramoun_zaatar', label: () => t('Rital Aramoun + Gallery Zaatar') },
];
const payerName = (p: PaidBy | null | undefined) => PAYERS.find((x) => x.value === p)?.label() ?? null;
function PaidTag({ by }: { by: PaidBy | null | undefined }) {
  const name = payerName(by);
  return name ? <Text style={[st.pill, { color: C.wine, backgroundColor: '#F6EEEC' }]}>💳 {name}</Text> : null;
}
const factoryById = (id: string | null) => cachedFactories().find((f) => f.id === id) ?? null;
const newKey = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ---------------- the list ----------------
export function ArrivalsList({ base, factoryId }: { base: string; factoryId?: string }) {
  const router = useRouter();
  const canWrite = useCanWriteArrivals();
  // a factory's page shows its arrivals; the main list opens on 🟡 Available
  const [view, setView] = useState<'available' | 'all'>(factoryId ? 'all' : 'available');
  const live = useLive(() => fetchArrivals(factoryId), [factoryId], `arrivals-${factoryId ?? 'all'}`, 'stock_arrivals');
  const avail = useLive(() => (factoryId ? Promise.resolve([] as AvailableItem[]) : fetchAvailable()), [factoryId], `available-${factoryId ?? 'all'}`, 'stock_moves');
  const [q, setQ] = useState('');
  const [payer, setPayer] = useState<'all' | PaidBy>('all');
  const words = useMemo(() => norm(q).split(' ').filter(Boolean), [q]);
  // 📅 day it came to the warehouse (opens on All days: stock waits for weeks) + ⬇️/⬆️ order
  const [day, setDay] = useState<string | null>(null);
  const sort = useSortDir();
  const list = useMemo(() => {
    const onDay = (iso: string) => !day || !!words.length || dayOfIso(iso) === day;
    const all = sortByDate(
      (live.data ?? []).filter((a) => (payer === 'all' || a.paid_by === payer) && onDay(a.received_at)),
      sort.dir,
      (a) => a.received_at,
    );
    if (!words.length) return all;
    return all.filter((a) => {
      const h = norm(
        [a.arrival_no, a.notes, a.factory?.name, a.factory?.name_ar, a.who?.full_name, ...(a.items ?? []).flatMap((i) => [i.name, i.color, i.dimensions, i.notes])]
          .filter(Boolean)
          .join(' '),
      );
      return words.every((w) => h.includes(w));
    });
  }, [live.data, words, payer, day, sort.dir]);
  const available = useMemo(() => {
    const onDay = (iso: string) => !day || !!words.length || dayOfIso(iso) === day;
    const all = sortByDate(
      (avail.data ?? []).filter((i) => (payer === 'all' || i.paid_by === payer) && onDay(i.received_at)),
      sort.dir,
      (i) => i.received_at,
    );
    if (!words.length) return all;
    return all.filter((i) => {
      const f = factoryById(i.factory_id);
      const h = norm([i.name, i.color, i.dimensions, i.arrival_no, f?.name, f?.name_ar].filter(Boolean).join(' '));
      return words.every((w) => h.includes(w));
    });
  }, [avail.data, words, payer, day, sort.dir]);
  const marked = useMemo(
    () => new Set([...(live.data ?? []).map((a) => dayOfIso(a.received_at)), ...(avail.data ?? []).map((i) => dayOfIso(i.received_at))]),
    [live.data, avail.data],
  );
  const availPieces = (avail.data ?? []).reduce((n, i) => n + i.left_qty, 0);
  const showAvail = view === 'available' && !factoryId;
  const cur = showAvail ? avail : live;

  const header = (
    <View style={{ gap: 12, marginBottom: 12 }}>
      <Text style={st.sub}>{t('Goods that came from a factory to the warehouse, not for a client order. When it is time, ➡️ send them out to a showroom or to a client.')}</Text>
      {canWrite ? <Btn title={t('➕ New arrival')} big onPress={() => router.push(`${base}/new` as never)} /> : null}
      {!factoryId ? (
        <Chips
          value={view}
          onChange={setView}
          options={[
            { value: 'available', label: avail.data ? tn(availPieces, '🟡 Available (1)', '🟡 Available ({0})') : t('🟡 Available') },
            { value: 'all', label: t('📥 All arrivals') },
          ]}
        />
      ) : null}
      <Chips
        value={payer}
        onChange={setPayer}
        leading={
          <>
            <DayChip day={day} onChange={setDay} marked={marked} />
            <SortChip dir={sort.dir} onChange={sort.setDir} />
          </>
        }
        options={[{ value: 'all' as const, label: t('💳 All') }, ...PAYERS.map((x) => ({ value: x.value, label: `💳 ${x.label()}` }))]}
      />
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder={t('🔎 Search: product, color, factory, IN-number...')}
        placeholderTextColor="#A9A1A0"
        style={st.search}
        autoCorrect={false}
      />
      {cur.error && !cur.data ? <Banner tone="warn" text={friendlyError(cur.error)} /> : null}
      {!cur.data && !cur.error ? <Loading /> : null}
    </View>
  );
  const refresh = <RefreshControl refreshing={cur.refreshing} onRefresh={cur.pullToRefresh} tintColor={C.wine} />;

  if (showAvail)
    return (
      <FlatList
        data={available}
        keyExtractor={(i) => i.item_id}
        contentContainerStyle={{ padding: 16, paddingBottom: 50 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={refresh}
        ListHeaderComponent={header}
        ListEmptyComponent={
          avail.data ? <Empty title={q ? t('Nothing found') : t('The warehouse is empty')} text={q ? undefined : t('Everything that arrived was sent out.')} /> : undefined
        }
        renderItem={({ item: i }) => <AvailableCard i={i} onPress={() => router.push(`${base}/${i.arrival_id}` as never)} />}
      />
    );

  return (
    <FlatList
      data={list}
      keyExtractor={(a) => a.id}
      contentContainerStyle={{ padding: 16, paddingBottom: 50 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={refresh}
      ListHeaderComponent={header}
      ListEmptyComponent={
        live.data ? <Empty title={q ? t('Nothing found') : t('No arrivals yet')} text={q ? undefined : t('When goods come to the warehouse without a client, record them here.')} /> : undefined
      }
      renderItem={({ item: a }) => <ArrivalCard a={a} onPress={() => router.push(`${base}/${a.id}` as never)} />}
    />
  );
}

// 🟡 one product waiting in the warehouse
function AvailableCard({ i, onPress }: { i: AvailableItem; onPress: () => void }) {
  const urls = usePhotoUrls(i.photos.slice(0, 1));
  const [now] = useState(() => Date.now());
  const days = Math.max(0, Math.floor((now - new Date(i.received_at).getTime()) / 86400000));
  return (
    <Card onPress={onPress}>
      <View style={[st.top, { alignItems: 'flex-start' }]}>
        {i.photos[0] ? <Photo uri={urls[i.photos[0]]} cacheKey={i.photos[0]} size={58} /> : null}
        <View style={{ flex: 1 }}>
          <Text style={st.itemName}>{i.name.split('\n')[0]}</Text>
          {i.color || i.dimensions ? <Text style={st.line}>{[i.color, i.dimensions].filter(Boolean).join(' · ')}</Text> : null}
          <Text style={st.meta}>
            🏭 {factoryName(factoryById(i.factory_id))} · {i.arrival_no}
          </Text>
          {i.paid_by ? <Text style={st.paidLine}>💳 {payerName(i.paid_by)}</Text> : null}
          <Text style={st.meta}>{days === 0 ? t('Arrived today') : tn(days, 'In the warehouse for 1 day', 'In the warehouse for {0} days')}</Text>
        </View>
        <View style={st.leftBox}>
          <Text style={st.leftNum}>{i.left_qty}</Text>
          <Text style={st.leftOf}>{t('of {0}', [i.qty])}</Text>
        </View>
      </View>
    </Card>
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
        <LeftTag left={piecesLeft(a)} />
      </View>
      {a.paid_by ? <Text style={st.paidLine}>💳 {payerName(a.paid_by)}</Text> : null}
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
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          <PaidTag by={a.paid_by} />
          <LeftTag left={piecesLeft(a)} />
        </View>
        <Text style={st.meta}>{t('Received {0} by {1}', [when(a.received_at), a.who?.full_name ?? '—'])}</Text>
        {a.edited_at ? <Text style={st.meta}>{t('✏️ Edited {0} by {1}', [when(a.edited_at), a.editor?.full_name ?? '—'])}</Text> : null}
        <Text style={[st.meta, { marginTop: 6, color: C.ink, fontWeight: '700' }]}>
          {tn((a.items ?? []).length, '1 product', '{0} products')} · {tn(pieces(a), '1 piece', '{0} pieces')}
        </Text>
        {a.notes ? <Text style={st.notes}>📝 {a.notes}</Text> : null}
      </Card>

      {(a.items ?? []).map((i, k) => (
        <ArrivalItemCard key={i.id} i={i} n={k + 1} onChanged={() => void live.reload()} />
      ))}

      {canWrite ? (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Btn title={t('✏️ Edit')} kind="soft" onPress={() => setEditing(true)} />
          {(a.items ?? []).some((i) => (i.moves ?? []).length) ? null : <Btn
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
          />}
        </View>
      ) : null}
    </ScrollView>
  );
}

// 🟡 "5 left" / ✅ "All sent out"
function LeftTag({ left }: { left: number }) {
  return left > 0 ? (
    <Text style={[st.pill, { color: '#8A5A00', backgroundColor: '#FFF4D6' }]}>{tn(left, '🟡 1 left in the warehouse', '🟡 {0} left in the warehouse')}</Text>
  ) : (
    <Text style={[st.pill, { color: '#1E7A43', backgroundColor: '#E5F6EC' }]}>{t('✅ All sent out')}</Text>
  );
}

// one product of an arrival: how many are left, where the others went, ➡️ Send out
function ArrivalItemCard({ i, n, onChanged }: { i: StockArrivalItem; n: number; onChanged: () => void }) {
  const canSend = useCanSendStock();
  const canUndo = useCanUndoMove();
  const [sending, setSending] = useState(false);
  const left = leftOf(i);
  const moves = i.moves ?? [];

  async function undo(m: StockMove) {
    const where =
      m.kind === 'showroom'
        ? t(m.branch?.name ?? m.to_branch ?? '')
        : m.kind === 'gallery'
          ? t(galleryName(m.to_place))
          : `${m.order_no ?? ''} · ${m.client_name ?? ''}`;
    const extra = m.kind === 'client' ? t('The product goes back to ⏳ waiting on that order.') : '';
    if (!(await ask(t('Undo this send-out?'), `${m.qty} → ${where}\n${t('The pieces come back to the warehouse.')} ${extra}`.trim(), t('↩️ Undo')))) return;
    try {
      await undoStockMove(m.id);
      onChanged();
    } catch (e) {
      say(t('Could not undo'), friendlyError(e));
    }
  }

  return (
    <Card>
      <View style={st.top}>
        <Text style={st.itemName}>
          {n}. {i.name}
        </Text>
        <Text style={st.qty}>× {i.qty}</Text>
      </View>
      {i.color ? <Text style={st.line}>{t('Color / fabric')}: {i.color}</Text> : null}
      {i.dimensions ? <Text style={st.line}>{t('Dimensions')}: {i.dimensions}</Text> : null}
      {i.notes ? <Text style={st.line}>📝 {i.notes}</Text> : null}
      {i.photos.length ? <ItemPhotos paths={i.photos} /> : null}

      <View style={{ flexDirection: 'row', marginTop: 10 }}>
        <LeftTag left={left} />
      </View>
      {moves.length ? (
        <View style={st.moves}>
          {moves.map((m) => (
            <View key={m.id} style={[st.move, m.undone_at ? { opacity: 0.55 } : null]}>
              <Text style={[st.moveMain, m.undone_at ? { textDecorationLine: 'line-through' } : null]}>
                {m.kind === 'showroom'
                  ? t('🏬 {0} → {1} showroom', [m.qty, t(m.branch?.name ?? m.to_branch ?? '')])
                  : m.kind === 'gallery'
                    ? t('🖼️ {0} → {1}', [m.qty, t(galleryName(m.to_place))])
                    : t('👤 {0} → {1} · {2}', [m.qty, m.order_no ?? '', m.client_name ?? ''])}
              </Text>
              <Text style={st.moveSub}>
                {t('by {0}', [m.who?.full_name ?? '—'])} · {when(m.at)}
                {m.driver ? ` · 🚚 ${m.driver.name}` : ''}
                {m.added ? ` · ${t('added to the order')}` : ''}
              </Text>
              {m.note ? <Text style={st.moveSub}>📝 {m.note}</Text> : null}
              {m.undone_at ? (
                <Text style={[st.moveSub, { color: C.danger }]}>{t('↩️ Undone by {0} · {1}', [m.undoer?.full_name ?? '—', when(m.undone_at)])}</Text>
              ) : canUndo ? (
                <Pressable onPress={() => undo(m)} hitSlop={8} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                  <Text style={{ color: C.wine, fontWeight: '700', fontSize: 13 }}>{t('↩️ Undo')}</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {canSend && left > 0 ? <Btn title={t('➡️ Send out')} big style={{ marginTop: 12 }} onPress={() => setSending(true)} /> : null}
      {sending ? <SendOutSheet item={i} left={left} onClose={() => setSending(false)} onDone={() => (setSending(false), onChanged())} /> : null}
    </Card>
  );
}

// ➡️ Send out: how many, then 🏬 a showroom or 👤 a client order
function SendOutSheet({ item, left, onClose, onDone }: { item: StockArrivalItem; left: number; onClose: () => void; onDone: () => void }) {
  const { profile } = useAuth();
  const isEmployee = profile?.role === 'employee';
  const myBranch = profile?.branch_id ?? null;
  const [qty, setQty] = useState(left);
  const [kind, setKind] = useState<'showroom' | 'client' | 'gallery' | null>(null);
  const [galleryId, setGalleryId] = useState<string>('');
  const [branches, setBranches] = useState<Branch[]>(cachedBranches);
  useEffect(() => {
    fetchBranches()
      .then(setBranches)
      .catch(() => {});
  }, []);
  const showrooms = isEmployee ? branches.filter((b) => b.id === myBranch) : branches;
  const [branchId, setBranchId] = useState<string>(isEmployee && myBranch ? myBranch : '');
  const [orders, setOrders] = useState<SendTarget[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [order, setOrder] = useState<SendTarget | null>(null);
  const [pick, setPick] = useState<string>(''); // an order product id, or 'add'
  const [note, setNote] = useState('');
  const [driver, setDriver] = useState<{ id: string; name: string } | null>(null); // 🚚 who carries it (required)
  const [pickDriver, setPickDriver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (kind !== 'client' || orders) return;
    fetchSendTargets()
      .then(setOrders)
      .catch((e) => setLoadErr(friendlyError(e)));
  }, [kind, orders]);

  const found = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    const all = orders ?? [];
    const hit = words.length
      ? all.filter((o) => {
          const h = norm([o.order_no, o.client_name, o.title, ...o.items.map((x) => x.name)].filter(Boolean).join(' '));
          return words.every((w) => h.includes(w));
        })
      : all;
    return hit.slice(0, 30);
  }, [orders, q]);

  const name = item.name.split('\n')[0];
  const where =
    kind === 'showroom' ? !!branchId : kind === 'gallery' ? !!galleryId : kind === 'client' ? !!order && !!pick : false;
  const ready = where && !!driver;
  const target =
    kind === 'showroom'
      ? t('{0} showroom', [t(branches.find((b) => b.id === branchId)?.name ?? '')])
      : kind === 'gallery'
        ? t(galleryName(galleryId))
        : order
        ? `${order.order_no ?? ''} · ${order.client_name}`
        : '';

  async function send() {
    setErr(null);
    setBusy(true);
    try {
      await sendStock({
        itemId: item.id,
        qty,
        kind: kind!,
        branchId: kind === 'showroom' ? branchId : kind === 'gallery' ? galleryId : null,
        orderId: kind === 'client' ? order!.id : null,
        orderItemId: kind === 'client' && pick !== 'add' ? pick : null,
        add: kind === 'client' && pick === 'add',
        note,
        driverId: driver?.id ?? null,
      });
      onDone();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={st.sheetBg}>
        <View style={st.sheet}>
          <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
            <Text style={st.askTitle}>{t('➡️ Send out')}</Text>
            <Text style={[st.askSub, { marginBottom: 14 }]}>{name}</Text>

            <Text style={st.smallLabel}>{tn(left, 'How many? (1 left)', 'How many? ({0} left)')}</Text>
            <View style={st.stepper}>
              <Pressable style={st.stepBtn} onPress={() => setQty((n) => Math.max(1, n - 1))} hitSlop={6}>
                <Text style={st.stepTxt}>−</Text>
              </Pressable>
              <Text style={st.stepNum}>{qty}</Text>
              <Pressable style={st.stepBtn} onPress={() => setQty((n) => Math.min(left, n + 1))} hitSlop={6}>
                <Text style={st.stepTxt}>+</Text>
              </Pressable>
            </View>

            <Text style={[st.smallLabel, { marginTop: 14 }]}>{t('Where to?')}</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Pressable style={[st.kind, kind === 'showroom' && st.kindOn]} onPress={() => setKind('showroom')}>
                <Text style={st.kindIcon}>🏬</Text>
                <Text style={[st.kindTxt, kind === 'showroom' && { color: C.white }]}>{t('A showroom')}</Text>
              </Pressable>
              <Pressable style={[st.kind, kind === 'client' && st.kindOn]} onPress={() => setKind('client')}>
                <Text style={st.kindIcon}>👤</Text>
                <Text style={[st.kindTxt, kind === 'client' && { color: C.white }]}>{t('A client order')}</Text>
              </Pressable>
            </View>
            {!isEmployee ? (
              <View style={{ flexDirection: 'row', marginTop: 10 }}>
                <Pressable style={[st.kind, st.kindWide, kind === 'gallery' && st.kindOn]} onPress={() => setKind('gallery')}>
                  <Text style={st.kindIcon}>🖼️</Text>
                  <Text style={[st.kindTxt, kind === 'gallery' && { color: C.white }]}>{t('Another gallery')}</Text>
                </Pressable>
              </View>
            ) : null}

            {kind === 'showroom' ? (
              <View style={{ marginTop: 14 }}>
                <Text style={st.smallLabel}>{t('Which showroom?')}</Text>
                <Chips value={branchId} onChange={setBranchId} options={showrooms.map((b) => ({ value: b.id, label: t(b.name) }))} />
              </View>
            ) : null}

            {kind === 'gallery' ? (
              <View style={{ marginTop: 14 }}>
                <Text style={st.smallLabel}>{t('Which gallery?')}</Text>
                <Chips value={galleryId} onChange={setGalleryId} options={GALLERIES.map((g) => ({ value: g.id, label: t(g.name) }))} />
              </View>
            ) : null}

            {kind === 'client' ? (
              <View style={{ marginTop: 14, gap: 8 }}>
                {order ? (
                  <>
                    <View style={[st.orderRow, st.orderOn]}>
                      <View style={{ flex: 1 }}>
                        <Text style={st.orderNo}>
                          {order.order_no ?? '—'} · {order.client_name}
                        </Text>
                        <Text style={st.moveSub} numberOfLines={1}>
                          {order.title}
                        </Text>
                      </View>
                      <Pressable onPress={() => (setOrder(null), setPick(''))} hitSlop={8}>
                        <Text style={{ color: C.wine, fontWeight: '700' }}>{t('Change')}</Text>
                      </Pressable>
                    </View>
                    <Text style={st.smallLabel}>{t('Which product of this order is it?')}</Text>
                    {order.items.map((x) => (
                      <Pressable key={x.id} style={[st.orderRow, pick === x.id && st.orderOn]} onPress={() => setPick(x.id)}>
                        <Text style={{ flex: 1, color: C.ink, fontSize: 15 }}>
                          {x.name.split('\n')[0]} × {x.qty}
                        </Text>
                        <Text style={st.moveSub}>{x.received_at ? t('✅ already in stock') : t('⏳ waiting')}</Text>
                      </Pressable>
                    ))}
                    <Pressable style={[st.orderRow, pick === 'add' && st.orderOn]} onPress={() => setPick('add')}>
                      <Text style={{ flex: 1, color: C.wine, fontSize: 15, fontWeight: '700' }}>{t('➕ Add it as a new product on this order')}</Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <TextInput
                      value={q}
                      onChangeText={setQ}
                      placeholder={t('🔎 Order number or client name')}
                      placeholderTextColor="#A9A1A0"
                      style={st.search}
                      autoCorrect={false}
                    />
                    {loadErr ? <Banner tone="warn" text={loadErr} /> : null}
                    {!orders && !loadErr ? <Loading /> : null}
                    {orders && !found.length ? <Text style={st.moveSub}>{t('No open order found.')}</Text> : null}
                    {found.map((o) => (
                      <Pressable key={o.id} style={st.orderRow} onPress={() => (setOrder(o), setPick(''))}>
                        <View style={{ flex: 1 }}>
                          <Text style={st.orderNo}>
                            {o.order_no ?? '—'} · {o.client_name}
                          </Text>
                          <Text style={st.moveSub} numberOfLines={1}>
                            {o.title}
                          </Text>
                        </View>
                        <BranchTag id={o.branch_id} />
                      </Pressable>
                    ))}
                  </>
                )}
              </View>
            ) : null}

            {kind ? (
              <View style={{ marginTop: 14 }}>
                <Text style={st.smallLabel}>{t('🚚 Driver *')}</Text>
                <Pressable onPress={() => setPickDriver(true)} style={[st.orderRow, driver ? st.orderOn : { borderStyle: 'dashed', borderColor: C.wine }]}>
                  <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: driver ? C.ink : C.wine }}>{driver ? `🚚 ${driver.name}` : t('Choose the driver')}</Text>
                  <Text style={{ color: C.wine, fontWeight: '700' }}>{driver ? t('Change') : '▾'}</Text>
                </Pressable>
              </View>
            ) : null}
            {kind ? (
              <View style={{ marginTop: 14 }}>
                <Field label={t('Note (optional)')} value={note} onChangeText={setNote} placeholder={t('e.g. for the window display')} />
              </View>
            ) : null}
            {err ? <Banner tone="error" text={err} /> : null}
            <Btn
              title={ready ? t('✓ Send {0} to {1}', [qty, target]) : t('✓ Send')}
              big
              busy={busy}
              disabled={!ready}
              onPress={send}
              style={{ marginTop: 8 }}
            />
            <Btn title={t('Cancel')} kind="ghost" onPress={onClose} style={{ marginTop: 10 }} />
          </ScrollView>
          {pickDriver ? (
            <DriverConfirm
              title={t('🚚 Which driver takes it?')}
              sub={name}
              initial={driver?.id}
              confirmLabel={(n) => t('✓ {0}', [n])}
              onConfirm={async (id, n) => {
                setDriver({ id, name: n });
              }}
              onClose={() => setPickDriver(false)}
            />
          ) : null}
        </View>
      </View>
    </Modal>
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
  const [paidBy, setPaidBy] = useState<string>(initial?.paid_by ?? '');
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

  async function save() {
    setErr(null);
    if (!factories.some((f) => f.id === factoryId)) return setErr(t('Choose the factory it came from.'));
    if (!PAYERS.some((x) => x.value === paidBy)) return setErr(t('Choose who paid for these products.'));
    const bad = items.findIndex((i) => !i.name.trim());
    if (bad >= 0) return setErr(t('Product {0} needs a name.', [bad + 1]));
    setBusy(true);
    try {
      const id = await saveArrival({ id: initial?.id ?? null, factoryId, paidBy, notes, items }, folder);
      onDone(id);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
      <Banner
        text={
          initial
            ? t('Editing {0}', [initial.arrival_no])
            : t('📥 Goods that came to the warehouse without a client. No prices. Where they go is decided later with ➡️ Send out.')
        }
      />
      <FactoryField factories={factories} value={factoryId} onChange={setFactoryId} />
      <View style={{ marginBottom: 14 }}>
        <Text style={st.smallLabel}>{t('💳 Paid by *')}</Text>
        <Chips value={paidBy} onChange={setPaidBy} options={PAYERS.map((x) => ({ value: x.value, label: x.label() }))} />
        <Text style={st.moveSub}>{t('Only a label. The products still go out with ➡️ Send out, to a client or any showroom.')}</Text>
      </View>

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
      {err ? <Banner tone="error" text={err} /> : null}
      <Btn title={initial ? t('Save changes') : t('✓ Save arrival')} big busy={busy} onPress={() => save()} style={{ marginTop: 6 }} />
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
  askTitle: { fontSize: 19, fontWeight: '800', color: C.ink, textAlign: 'center' },
  askSub: { fontSize: 14, color: C.muted, textAlign: 'center', marginTop: 6 },
  paidLine: { fontSize: 14, fontWeight: '800', color: C.wine, marginTop: 4 },
  pill: { fontSize: 12, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  leftBox: { alignItems: 'center', minWidth: 54, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 12, backgroundColor: '#FFF4D6' },
  leftNum: { fontSize: 22, fontWeight: '900', color: '#8A5A00' },
  leftOf: { fontSize: 11, color: '#8A5A00', fontWeight: '700' },
  moves: { marginTop: 10, gap: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 },
  move: { gap: 2 },
  moveMain: { fontSize: 14, fontWeight: '700', color: C.ink },
  moveSub: { fontSize: 12, color: C.muted },
  sheetBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '92%', backgroundColor: C.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, width: '100%', maxWidth: 640, alignSelf: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 6 },
  stepBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.stone, alignItems: 'center', justifyContent: 'center' },
  stepTxt: { fontSize: 26, fontWeight: '800', color: C.wine },
  stepNum: { fontSize: 26, fontWeight: '900', color: C.ink, minWidth: 40, textAlign: 'center' },
  kind: { flex: 1, borderWidth: 1.5, borderColor: C.line, borderRadius: 16, paddingVertical: 14, alignItems: 'center', gap: 4 },
  kindOn: { backgroundColor: C.wine, borderColor: C.wine },
  kindWide: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  kindIcon: { fontSize: 26 },
  kindTxt: { fontSize: 15, fontWeight: '800', color: C.ink },
  orderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: C.line, borderRadius: 14, padding: 12 },
  orderOn: { borderColor: C.wine, backgroundColor: '#FBF1F2' },
  orderNo: { fontSize: 15, fontWeight: '800', color: C.wine },
  zoomBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: 12 },
  x: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center' },
});
