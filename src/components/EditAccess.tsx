// Employees and editing (0016, 0030):
//   * their own order only, details open 30 minutes after creating, money locked
//   * two separate requests to the owner / supervisor, each opens 30 minutes:
//       ✏️ "Permission to edit order"  -> client, products, photos, dates, notes
//       💰 "Permission to edit price"  -> total, discount, delivery, deposit, payments
// The database checks all of this too; these cards just say it in words.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { branchName } from '@/components/BranchMove';
import { decideEditAccess, fetchAccessRequests, fetchEditState, requestEditAccess, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { say } from '@/lib/dialog';
import { when } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { ownerLike, type AccessKind, type AccessRequest, type EditLevel, type EditState } from '@/lib/types';
import { Btn, Card } from './ui';

// minutes left, counted with the server's clock (a phone with a wrong clock can't cheat or get confused)
type Loaded = EditState & { phoneAt: number }; // when the phone got the answer
function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(i);
  }, []);
  return now;
}
function minutesLeft(state: Loaded | null, untilIso: string | null, clock: number) {
  if (!state || !untilIso) return 0;
  const serverNow = new Date(state.now).getTime() + (clock - state.phoneAt);
  return Math.max(0, Math.ceil((new Date(untilIso).getTime() - serverNow) / 60000));
}

// the employee's level on this order. Owner / supervisor: always 'all'. null while loading.
export function useEditState(orderId: string) {
  const role = useAuth().profile?.role;
  const isEmployee = role === 'employee';
  const live = useLive(
    async (): Promise<Loaded | 'old' | null> => {
      if (!isEmployee) return null;
      const st = await fetchEditState(orderId);
      return st ? { ...st, phoneAt: Date.now() } : 'old'; // 'old' = 0016 not run yet: no lock
    },
    [orderId, isEmployee],
    `edit-${orderId}`,
    'edit_access',
  );
  const old = live.data === 'old';
  const state = live.data && live.data !== 'old' ? live.data : null;
  const clock = useClock();
  const detailsLeft = minutesLeft(state, state?.details_until ?? null, clock); // the first 30 minutes
  const orderLeft = minutesLeft(state, state?.order_until ?? null, clock); // ✏️ given
  // 💰 given (before 0030 the only access, "everything", came as grant_until)
  const priceLeft = minutesLeft(state, (state?.price_until !== undefined ? state.price_until : state?.grant_until) ?? null, clock);
  const grantLeft = Math.min(orderLeft, priceLeft);
  // worked out from the times, so it goes down by itself when the time runs out (no refresh needed)
  let canDetails = true;
  let canMoney = true;
  if (isEmployee && !old) {
    if (!state) {
      canDetails = !!live.error; // offline: let him type, the database decides on upload
      canMoney = false;
    } else if (!state.mine) {
      canDetails = canMoney = false;
    } else {
      canDetails = detailsLeft > 0 || orderLeft > 0 || (!!state.grant_until && state.order_until === undefined && priceLeft > 0);
      canMoney = priceLeft > 0;
    }
  }
  const level: EditLevel = canDetails && canMoney ? 'all' : canDetails ? 'details' : canMoney ? 'money' : 'none';
  return {
    orderId,
    isEmployee,
    state,
    level,
    canDetails,
    canMoney,
    detailsLeft: Math.max(detailsLeft, orderLeft),
    priceLeft,
    grantLeft,
    loading: isEmployee && !live.data && !live.error,
    reload: live.reload,
  };
}

// the employee's card on the order: ✏️ order details and 💰 prices, each with its own button
export function EditAccessCard({ edit }: { edit: ReturnType<typeof useEditState> }) {
  const [busy, setBusy] = useState<AccessKind | null>(null);
  const { state, canDetails, canMoney, detailsLeft, priceLeft } = edit;
  if (!edit.isEmployee || !state) return null;

  if (!state.mine) {
    return (
      <Card style={st.grey}>
        <Text style={st.head}>{t('🔒 View only')}</Text>
        <Text style={st.line}>{t('Only {0} (who created this order) can edit it.', [state.creator ?? '—'])}</Text>
      </Card>
    );
  }

  async function ask(kind: 'order' | 'price') {
    setBusy(kind);
    try {
      await requestEditAccess(edit.orderId, kind);
      await edit.reload();
    } catch (e) {
      say(t('Could not send'), friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  const orderPending = state.order_pending_at ?? (state.order_until === undefined ? state.pending_at : null);
  const pricePending = state.price_pending_at ?? (state.price_until === undefined ? state.pending_at : null);
  const orderRefused = state.order_refused_at ?? null;
  const priceRefused = state.price_refused_at ?? (state.price_until === undefined ? state.refused_at : null);

  return (
    <Card style={canDetails && canMoney ? st.green : canDetails || canMoney ? st.amber : st.grey}>
      {/* ✏️ order details */}
      <View style={st.part}>
        {canDetails ? (
          <>
            <Text style={st.head}>{tn(detailsLeft, '✏️ Order: open, 1 minute left', '✏️ Order: open, {0} minutes left')}</Text>
            <Text style={st.line}>{t('Client, products, photos, dates and notes can be changed.')}</Text>
            {state.order_by && edit.detailsLeft > 0 ? <Text style={st.given}>{t('🔓 Given by {0}', [state.order_by])}</Text> : null}
          </>
        ) : (
          <>
            <Text style={st.head}>{t('🔒 Order: closed')}</Text>
            <Text style={st.line}>{t('To change the client, products, photos, dates or notes, ask the owner.')}</Text>
            {orderRefused && !orderPending ? <Text style={st.refused}>{t('✕ Your last request was refused {0}.', [when(orderRefused)])}</Text> : null}
            {orderPending ? (
              <View style={st.waiting}>
                <Text style={st.waitingText}>{t('⏳ Asked {0}. Waiting for the owner or the supervisor...', [when(orderPending)])}</Text>
              </View>
            ) : (
              <Btn title={t('✏️ Ask to edit the order')} busy={busy === 'order'} style={{ marginTop: 10 }} onPress={() => ask('order')} />
            )}
          </>
        )}
      </View>
      {/* 💰 prices */}
      <View style={[st.part, st.partLine]}>
        {canMoney ? (
          <>
            <Text style={st.head}>{tn(priceLeft, '💰 Price: open, 1 minute left', '💰 Price: open, {0} minutes left')}</Text>
            <Text style={st.line}>{t('Total, discount, delivery, deposit and payments can be changed.')}</Text>
            {state.price_by ? <Text style={st.given}>{t('🔓 Given by {0}', [state.price_by])}</Text> : null}
          </>
        ) : (
          <>
            <Text style={st.head}>{t('🔒 Price: locked')}</Text>
            <Text style={st.line}>{t('To change the price, discount or deposit, ask the owner. (Recording a new payment needs no permission.)')}</Text>
            {priceRefused && !pricePending ? <Text style={st.refused}>{t('✕ Your last request was refused {0}.', [when(priceRefused)])}</Text> : null}
            {pricePending ? (
              <View style={st.waiting}>
                <Text style={st.waitingText}>{t('⏳ Asked {0}. Waiting for the owner or the supervisor...', [when(pricePending)])}</Text>
              </View>
            ) : (
              <Btn title={t('💰 Ask to edit the price')} kind="soft" busy={busy === 'price'} style={{ marginTop: 10 }} onPress={() => ask('price')} />
            )}
          </>
        )}
      </View>
    </Card>
  );
}

// owner / supervisor: "Rana asks to edit" with Give / Refuse
export function AccessRequestRow({ r, onDone, showOrder }: { r: AccessRequest; onDone: () => void; showOrder?: boolean }) {
  const [busy, setBusy] = useState<'give' | 'refuse' | null>(null);
  async function decide(give: boolean) {
    setBusy(give ? 'give' : 'refuse');
    try {
      const res = await decideEditAccess(r.id, give);
      if (res === 'already_answered') say(t('Already answered'), t('The owner or the supervisor answered this request already.'));
      onDone();
    } catch (e) {
      say(t('Could not save'), friendlyError(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <View style={st.req}>
      <Text style={st.reqText}>
        {r.kind === 'branch'
          ? t('🔀 Move order: {0} asks to move {1} from {2} to {3}', [r.who?.full_name ?? '—', r.order?.order_no ?? '', branchName(r.from_branch ?? r.order?.branch_id), branchName(r.to_branch)])
          : r.kind === 'price'
          ? t('💰 Permission to edit price: {0}', [r.who?.full_name ?? '—'])
          : r.kind === 'order'
            ? t('✏️ Permission to edit order: {0}', [r.who?.full_name ?? '—'])
            : t('🔑 {0} asks to edit', [r.who?.full_name ?? '—'])}
        {showOrder && r.order && r.kind !== 'branch' ? <Text style={{ color: C.wine }}>{` ${r.order.order_no ?? ''} · ${r.order.client_name}`}</Text> : null}
      </Text>
      <Text style={st.reqMeta}>
        {r.kind === 'branch'
          ? t('{0} · client: {1} · giving it moves the order now (same date, new number of {2})', [when(r.requested_at), r.order?.client_name ?? '', branchName(r.to_branch)])
          : r.kind === 'price'
          ? t('{0} · giving it opens the prices and payments for 30 minutes (not the order details)', [when(r.requested_at)])
          : r.kind === 'order'
            ? t('{0} · giving it opens the order details for 30 minutes (not the prices)', [when(r.requested_at)])
            : t('{0} · giving it opens everything (prices too) for 30 minutes', [when(r.requested_at)])}
      </Text>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        <Btn title={t('✕ Refuse')} kind="ghost" style={{ flex: 1 }} busy={busy === 'refuse'} onPress={() => decide(false)} />
        <Btn title={r.kind === 'branch' ? t('✓ Move it') : t('✓ Give access')} style={{ flex: 1.4 }} busy={busy === 'give'} onPress={() => decide(true)} />
      </View>
    </View>
  );
}

// owner / supervisor: the requests waiting (on one order, or all of them)
export function AccessRequests({ orderId, showOrder }: { orderId?: string; showOrder?: boolean }) {
  const isOwner = ownerLike(useAuth().profile?.role);
  const live = useLive(
    () => (isOwner ? fetchAccessRequests(orderId) : Promise.resolve([] as AccessRequest[])),
    [isOwner, orderId],
    `access-${orderId ?? 'all'}`,
    'edit_access',
  );
  const list = live.data ?? [];
  if (!list.length) return null;
  return (
    <Card style={st.amber}>
      {list.map((r) => (
        <AccessRequestRow key={r.id} r={r} showOrder={showOrder} onDone={() => void live.reload()} />
      ))}
    </Card>
  );
}

const st = StyleSheet.create({
  head: { fontSize: 16, fontWeight: '800', color: C.ink },
  line: { fontSize: 14, color: C.muted, marginTop: 4, lineHeight: 20 },
  refused: { fontSize: 13, color: C.danger, marginTop: 6, fontWeight: '600' },
  grey: { backgroundColor: '#F4F1F0', borderColor: C.line },
  amber: { backgroundColor: '#FFF8E8', borderColor: '#F0DDB0' },
  green: { backgroundColor: '#E9F6EE', borderColor: '#BFE3CC' },
  waiting: { backgroundColor: C.white, borderRadius: R.md, padding: 10, marginTop: 10, borderWidth: 1, borderColor: '#F0DDB0' },
  waitingText: { fontSize: 14, color: C.ink, fontWeight: '600' },
  req: { paddingVertical: 4 },
  part: { paddingVertical: 2 },
  partLine: { borderTopWidth: 1, borderTopColor: 'rgba(0,0,0,0.08)', marginTop: 12, paddingTop: 12 },
  given: { fontSize: 13, color: '#1E7A43', marginTop: 4, fontWeight: '700' },
  reqText: { fontSize: 15, fontWeight: '800', color: C.ink },
  reqMeta: { fontSize: 12, color: C.muted, marginTop: 3 },
});
