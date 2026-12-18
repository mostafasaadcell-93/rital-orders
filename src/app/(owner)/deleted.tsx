// 🗑️ Deleted orders (owner + supervisor): every deleted order is kept in full by the database (0033)
// and can be put back exactly as it was with ♻️ Restore.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { BranchTag } from '@/components/order-bits';
import { Banner, Btn, Card, Empty, Loading } from '@/components/ui';
import { cachedBranches, fetchDeletedOrders, restoreDeletedOrder, useLive, type DeletedOrder } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ask, say } from '@/lib/dialog';
import { when } from '@/lib/format';
import { t, tn } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import { ownerLike } from '@/lib/types';

export default function DeletedOrders() {
  const router = useRouter();
  const { profile } = useAuth();
  const allowed = ownerLike(profile?.role);
  const live = useLive(() => (allowed ? fetchDeletedOrders() : Promise.resolve([] as DeletedOrder[])), [allowed], 'deleted', 'deleted_orders');
  const [busy, setBusy] = useState<number | null>(null);
  const [branchName] = useState(() => new Map(cachedBranches().map((b) => [b.id, b.name])));

  async function restore(d: DeletedOrder) {
    const ok = await ask(
      t('Restore {0}?', [d.order_no ?? '']),
      t('The order comes back exactly as it was: products, client details, payments, photos and history.'),
      t('♻️ Restore'),
    );
    if (!ok) return;
    setBusy(d.id);
    try {
      const id = await restoreDeletedOrder(d.id);
      await live.reload();
      router.push(`/order/${id}`);
    } catch (e) {
      say(t('Could not restore'), friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  if (!allowed) return <Empty title={t('Only the owner and the supervisor can see deleted orders.')} />;
  return (
    <FlatList
      style={{ backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
      data={live.data ?? []}
      keyExtractor={(d) => String(d.id)}
      refreshControl={<RefreshControl refreshing={false} onRefresh={live.reload} />}
      ListHeaderComponent={
        <View style={{ marginBottom: 4 }}>
          {live.error && !live.data ? <Banner tone="warn" text={friendlyError(live.error)} /> : null}
          <Text style={st.intro}>{t('Deleted orders are kept here with everything. Restore brings one back exactly as it was.')}</Text>
        </View>
      }
      ListEmptyComponent={live.data ? <Empty title={t('No deleted orders')} /> : <Loading />}
      renderItem={({ item: d }) => (
        <Card>
          <View style={st.top}>
            <Text style={st.no}>{d.order_no}</Text>
            {d.branch_id ? <BranchTag id={d.branch_id} name={branchName.get(d.branch_id)} /> : null}
          </View>
          <Text style={st.client} numberOfLines={1}>{d.client_name}</Text>
          {d.title ? <Text style={st.title} numberOfLines={1}>{d.title}</Text> : null}
          <Text style={st.meta}>
            {t('🗑️ Deleted {0}', [when(d.deleted_at)])}
            {d.who ? ` · ${t('by {0}', [d.who])}` : ''}
            {d.items ? ` · ${tn(d.items, '1 product', '{0} products')}` : ''}
          </Text>
          <Btn title={t('♻️ Restore')} kind="soft" style={{ marginTop: 10 }} busy={busy === d.id} disabled={busy !== null} onPress={() => restore(d)} />
        </Card>
      )}
    />
  );
}

const st = StyleSheet.create({
  intro: { color: C.muted, fontSize: 14, lineHeight: 20 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  no: { color: C.wine, fontWeight: '800', fontSize: 17, letterSpacing: 0.5 },
  client: { fontSize: 18, fontWeight: '800', color: C.ink, marginTop: 6, textAlign: 'left', writingDirection: 'auto' },
  title: { color: C.muted, fontSize: 14, marginTop: 2 },
  meta: { color: C.muted, fontSize: 13, marginTop: 8 },
});
