// 🔀 Move an order to another branch (made in the wrong branch by mistake) (0035).
// Owner / supervisor: moves right away. Employee of the order's branch: asks, and the move happens
// when the owner or the supervisor gives it. Same date, same everything; the new branch's next number.
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Btn } from '@/components/ui';
import { cachedBranches, fetchMyBranchMove, moveOrderBranch, requestBranchMove, useLive } from '@/lib/api';
import { ask, say } from '@/lib/dialog';
import { when } from '@/lib/format';
import { t } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Order } from '@/lib/types';

export function branchName(id: string | null | undefined) {
  return t(cachedBranches().find((b) => b.id === id)?.name ?? id ?? '');
}

export function BranchMove({ order, owner, employee, onMoved }: { order: Order; owner: boolean; employee: boolean; onMoved: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const mine = useLive(() => (employee ? fetchMyBranchMove(order.id) : Promise.resolve(null)), [employee, order.id], `move-${order.id}`, 'edit_access');
  const req = mine.data;
  const waiting = req?.status === 'pending';
  if (!owner && !employee) return null;
  if (!owner && order.status === 'delivered' && !waiting) return null;

  async function pick(to: string) {
    setOpen(false);
    const from = branchName(order.branch_id);
    const target = branchName(to);
    if (owner) {
      const ok = await ask(
        t('Move {0} to {1}?', [order.order_no ?? '', target]),
        t('From {0} to {1}. The order keeps its date, products, client, payments and photos, and takes the next number of {1}.', [from, target]),
        t('🔀 Move'),
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      if (owner) {
        const no = await moveOrderBranch(order.id, to);
        say(t('Moved ✅'), t('{0} is now {1} in {2}.', [order.order_no ?? '', no, target]));
        onMoved();
      } else {
        await requestBranchMove(order.id, to);
        await mine.reload();
        say(t('Request sent ✅'), t('The owner or the supervisor will see "Move {0}: {1} → {2}". The order moves when they give it.', [order.order_no ?? '', from, target]));
      }
    } catch (e) {
      say(t('Could not save'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const others = cachedBranches().filter((b) => b.id !== order.branch_id);
  return (
    <View style={{ marginTop: 10 }}>
      {waiting ? (
        <View style={st.wait}>
          <Text style={st.waitTitle}>{t('🔀 Waiting: move to {0}', [branchName(req?.to_branch)])}</Text>
          <Text style={st.waitMeta}>{t('Asked {0} · the owner or the supervisor must give it', [when(req?.requested_at)])}</Text>
        </View>
      ) : req?.status === 'refused' ? (
        <Text style={st.refused}>{t('✕ Move to {0} refused · {1}', [branchName(req.to_branch), when(req.decided_at)])}</Text>
      ) : null}
      <Btn
        title={owner ? t('🔀 Move to another branch') : waiting ? t('🔀 Change the branch asked for') : t('🔀 Ask to move to another branch')}
        kind="ghost"
        busy={busy}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <Pressable style={st.backdrop} onPress={() => setOpen(false)}>
            <Pressable style={st.sheet} onPress={() => {}}>
              <Text style={st.title}>{t('Move {0} to which branch?', [order.order_no ?? ''])}</Text>
              <Text style={st.sub}>{t('Now in {0}. Same date, same everything.', [branchName(order.branch_id)])}</Text>
              {others.map((b) => (
                <Pressable key={b.id} style={st.opt} onPress={() => void pick(b.id)} accessibilityRole="button">
                  <Text style={st.optTxt}>{t(b.name)}</Text>
                  <Text style={st.optArrow}>›</Text>
                </Pressable>
              ))}
              {!owner ? <Text style={st.note}>{t('The owner or the supervisor must give it before the order moves.')}</Text> : null}
              <Btn title={t('Cancel')} kind="ghost" style={{ marginTop: 8 }} onPress={() => setOpen(false)} />
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  wait: { backgroundColor: '#FDF1D8', borderRadius: 12, padding: 12, marginBottom: 8 },
  waitTitle: { fontWeight: '800', color: '#8A5A00', fontSize: 15 },
  waitMeta: { color: '#8A5A00', fontSize: 13, marginTop: 4 },
  refused: { color: C.danger, fontWeight: '700', fontSize: 14, marginBottom: 8 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 18 },
  sheet: { backgroundColor: C.white, borderRadius: 20, padding: 18, width: '100%', maxWidth: 420, alignSelf: 'center' },
  title: { fontSize: 18, fontWeight: '800', color: C.ink },
  sub: { color: C.muted, fontSize: 14, marginTop: 4, marginBottom: 12 },
  opt: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 14, borderRadius: 14, backgroundColor: C.stone, marginBottom: 8 },
  optTxt: { fontSize: 16, fontWeight: '700', color: C.ink },
  optArrow: { fontSize: 22, color: C.wine, fontWeight: '800' },
  note: { color: C.muted, fontSize: 13, marginTop: 4 },
});
