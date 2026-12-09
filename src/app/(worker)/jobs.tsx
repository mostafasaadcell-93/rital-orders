import { Stack, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { BranchTag, ReceivedProgress } from '@/components/order-bits';
import { Banner, Btn, Card, Chips, Empty, Loading, Photo, StatusPill, Tag, usePhotoUrls } from '@/components/ui';
import { cachedBranches, fetchBranches, fetchWorkerOrders, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dayOnly, when } from '@/lib/format';
import { C } from '@/lib/theme';
import type { Order } from '@/lib/types';
import { doAction, nextAction, receivedCount } from '@/lib/worker-actions';
import { t, tn } from '@/lib/i18n';
import { LangToggle } from '@/components/Lang';

type Tab = 'waiting' | 'stock' | 'done';

export default function Jobs() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const [tab, setTab] = useState<Tab>('waiting');
  const [branch, setBranch] = useState<string>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const live = useLive(fetchWorkerOrders, [], 'worker');
  const [branches, setBranches] = useState(cachedBranches);
  useEffect(() => {
    fetchBranches().then(setBranches).catch(() => {});
  }, []);
  const orders = useMemo(() => live.data ?? [], [live.data]);

  const lists = useMemo(() => {
    const inBranch = (o: Order) => branch === 'all' || o.branch_id === branch;
    return {
      waiting: orders.filter((o) => o.status === 'pending' && inBranch(o)),
      stock: orders.filter((o) => o.status === 'in_stock' && inBranch(o)),
      done: orders.filter((o) => o.status === 'delivered' && inBranch(o)),
    };
  }, [orders, branch]);
  const shown = lists[tab];
  const thumbs = usePhotoUrls(shown.slice(0, 40).map((o) => o.items?.[0]?.photos[0]).filter((p): p is string => !!p));


  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: t('Hi {0} 🔧', [profile?.full_name.split(' ')[0] ?? '']),
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 6 }}>
              <LangToggle />
              <Pressable onPress={signOut} hitSlop={10}>
                <Text style={{ color: C.wine, fontWeight: '700' }}>{t('Log out')}</Text>
              </Pressable>
            </View>
          ),
        }}
      />
      <FlatList
        data={shown}
        keyExtractor={(o) => o.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <View style={{ marginBottom: 14, gap: 10 }}>
            {live.error ? <Banner tone="warn" text={t('No internet. Connect to update orders.')} /> : null}
            <Chips<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: 'waiting', label: t('⏳ From factory {0}', [lists.waiting.length]) },
                { value: 'stock', label: t('📦 In stock {0}', [lists.stock.length]) },
                { value: 'done', label: t('✅ Delivered') },
              ]}
            />
            {branches.length ? (
              <Chips
                value={branch}
                onChange={setBranch}
                options={[{ value: 'all', label: t('All branches') }, ...branches.map((b) => ({ value: b.id, label: t(b.name) }))]}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          live.data ? (
            <Empty
              title={tab === 'waiting' ? t('Nothing waiting from factories 🎉') : tab === 'stock' ? t('Nothing in stock to deliver') : t('Nothing delivered lately')}
              text={tab === 'waiting' ? undefined : tab === 'stock' ? t('Orders land here when all their products are switched ON.') : undefined}
            />
          ) : live.error ? undefined : (
            <Loading />
          )
        }
        renderItem={({ item: o }) => {
          const a = nextAction(o);
          const rc = receivedCount(o);
          const first = o.items?.[0]?.photos[0];
          return (
            <Card onPress={() => router.push(`/job/${o.id}`)}>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Photo uri={thumbs[first ?? '']} cacheKey={first} size={70} />
                <View style={{ flex: 1 }}>
                  <View style={st.top}>
                    <Text style={st.no}>{o.order_no}</Text>
                    <StatusPill status={o.status} />
                  </View>
                  <Text style={st.title} numberOfLines={2}>
                    {o.title}
                  </Text>
                  <Text style={st.client}>👤 {o.client_name}</Text>
                  <View style={[st.top, { marginTop: 6, justifyContent: 'flex-start', gap: 6, flexWrap: 'wrap' }]}>
                    <BranchTag id={o.branch_id} name={o.branch?.name} />
                    <Tag text={tn(o.items?.length ?? 0, '1 item', '{0} items')} />
                    {o.delivery_date && o.status !== 'delivered' ? <Tag text={`🚚 ${dayOnly(o.delivery_date)}`} /> : null}
                  </View>
                  {o.status !== 'delivered' ? <ReceivedProgress {...rc} compact /> : null}
                  {o.status === 'delivered' ? <Text style={st.meta}>{t('Delivered {0} by {1}', [when(o.delivered_at), o.taker?.full_name ?? '—'])}</Text> : null}
                </View>
              </View>
              {a ? (
                <Btn
                  title={a.label}
                  kind="primary"
                  style={{ marginTop: 12 }}
                  busy={busy === o.id}
                  onPress={async () => {
                    setBusy(o.id);
                    await doAction(a);
                    await live.reload();
                    setBusy(null);
                  }}
                />
              ) : null}
            </Card>
          );
        }}
      />
    </View>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  no: { fontWeight: '800', color: C.wine, fontSize: 14, letterSpacing: 0.5 },
  title: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  client: { fontSize: 14, color: C.muted, marginTop: 2 },
  meta: { fontSize: 12, color: C.muted, marginTop: 6 },
});
