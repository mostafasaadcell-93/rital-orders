// Employees and editing (0016):
//   * their own order only, details open 30 minutes after creating, money locked
//   * "🔑 Ask for access" -> owner / supervisor -> everything open 30 minutes
// The database checks all of this too; these cards just say it in words.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { decideEditAccess, fetchAccessRequests, fetchEditState, requestEditAccess, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { say } from '@/lib/dialog';
import { when } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { ownerLike, type AccessRequest, type EditLevel, type EditState } from '@/lib/types';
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
  const detailsLeft = minutesLeft(state, state?.details_until ?? null, clock);
  const grantLeft = minutesLeft(state, state?.grant_until ?? null, clock);
  // worked out from the times, so it goes down by itself when the time runs out (no refresh needed)
  let level: EditLevel = 'all';
  if (isEmployee && !old) {
    if (!state) level = live.error ? 'details' : 'none'; // offline: let him type, the database decides on upload
    else if (!state.mine) level = 'none';
    else if (grantLeft > 0) level = 'all';
    else if (detailsLeft > 0) level = 'details';
    else level = 'none';
  }
  return { orderId, isEmployee, state, level, detailsLeft, grantLeft, loading: isEmployee && !live.data && !live.error, reload: live.reload };
}

// the employee's card on the order
export function EditAccessCard({ edit }: { edit: ReturnType<typeof useEditState> }) {
  const [busy, setBusy] = useState(false);
  const { state, level, detailsLeft, grantLeft } = edit;
  if (!edit.isEmployee || !state) return null;

  if (!state.mine) {
    return (
      <Card style={st.grey}>
        <Text style={st.head}>{t('🔒 View only')}</Text>
        <Text style={st.line}>{t('Only {0} (who created this order) can edit it.', [state.creator ?? '—'])}</Text>
      </Card>
    );
  }

  async function askAccess(orderId: string) {
    setBusy(true);
    try {
      await requestEditAccess(orderId);
      await edit.reload();
    } catch (e) {
      say(t('Could not send'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const askBtn = state.pending_at ? (
    <View style={st.waiting}>
      <Text style={st.waitingText}>{t('⏳ Asked {0}. Waiting for the owner or the supervisor...', [when(state.pending_at)])}</Text>
    </View>
  ) : (
    <Btn title={t('🔑 Ask for access')} kind={level === 'none' ? 'primary' : 'soft'} busy={busy} style={{ marginTop: 10 }} onPress={() => askAccess(edit.orderId)} />
  );

  if (level === 'all') {
    return (
      <Card style={st.green}>
        <Text style={[st.head, { color: '#1E7A43' }]}>{t('🔓 Access given by {0}', [state.granted_by ?? t('the owner')])}</Text>
        <Text style={st.line}>{tn(grantLeft, 'You can edit everything, prices too, for 1 more minute.', 'You can edit everything, prices too, for {0} more minutes.')}</Text>
      </Card>
    );
  }
  if (level === 'details') {
    return (
      <Card style={st.amber}>
        <Text style={st.head}>{tn(detailsLeft, '✏️ 1 minute left to edit', '✏️ {0} minutes left to edit')}</Text>
        <Text style={st.line}>{t('Client, products, photos, dates and notes can still be changed. 💰 Prices and money are locked.')}</Text>
        {state.refused_at && !state.pending_at ? <Text style={st.refused}>{t('✕ Your last request was refused {0}.', [when(state.refused_at)])}</Text> : null}
        {askBtn}
      </Card>
    );
  }
  return (
    <Card style={st.grey}>
      <Text style={st.head}>{t('🔒 Editing is closed')}</Text>
      <Text style={st.line}>{t('The 30 minutes after creating this order are over. To change anything, ask the owner or the supervisor.')}</Text>
      {state.refused_at && !state.pending_at ? <Text style={st.refused}>{t('✕ Your last request was refused {0}.', [when(state.refused_at)])}</Text> : null}
      {askBtn}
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
        {t('🔑 {0} asks to edit', [r.who?.full_name ?? '—'])}
        {showOrder && r.order ? <Text style={{ color: C.wine }}>{` ${r.order.order_no ?? ''} · ${r.order.client_name}`}</Text> : null}
      </Text>
      <Text style={st.reqMeta}>{t('{0} · giving it opens everything (prices too) for 30 minutes', [when(r.requested_at)])}</Text>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        <Btn title={t('✕ Refuse')} kind="ghost" style={{ flex: 1 }} busy={busy === 'refuse'} onPress={() => decide(false)} />
        <Btn title={t('✓ Give access')} style={{ flex: 1.4 }} busy={busy === 'give'} onPress={() => decide(true)} />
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
  reqText: { fontSize: 15, fontWeight: '800', color: C.ink },
  reqMeta: { fontSize: 12, color: C.muted, marginTop: 3 },
});
