import { Stack, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { BranchTag } from '@/components/order-bits';
import { Banner, Btn, Card, Chips, Empty, Loading, Photo, StatusPill, Tag, usePhotoUrls } from '@/components/ui';
import { cachedBranches, fetchBranches, fetchWorkerOrders, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dayOnly, when } from '@/lib/format';
import { C } from '@/lib/theme';
import type { Order } from '@/lib/types';
import { doAction, nextAction } from '@/lib/worker-actions';

type Tab = 'open' | 'mine' | 'done';

export default function Jobs() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const me = profile!.id;
  const [tab, setTab] = useState<Tab>('open');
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
      open: orders.filter((o) => !o.taken_by && o.status !== 'delivered' && inBranch(o)),
      mine: orders.filter((o) => o.taken_by === me && o.status !== 'delivered' && inBranch(o)),
      done: orders.filter((o) => o.status === 'delivered' && inBranch(o)),
    };
  }, [orders, me, branch]);
  const shown = lists[tab];
  const thumbs = usePhotoUrls(shown.slice(0, 40).map((o) => o.items?.[0]?.photos[0]).filter((p): p is string => !!p));


  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: `Hi ${profile?.full_name.split(' ')[0] ?? ''} 🔧`,
          headerRight: () => (
            <Pressable onPress={signOut} hitSlop={10}>
              <Text style={{ color: C.wine, fontWeight: '700' }}>Log out</Text>
            </Pressable>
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
            {live.error ? <Banner tone="warn" text="No internet. Connect to take orders and update them." /> : null}
            <Chips<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: 'open', label: `Open ${lists.open.length}` },
                { value: 'mine', label: `My orders ${lists.mine.length}` },
                { value: 'done', label: 'Delivered' },
              ]}
            />
            {branches.length ? (
              <Chips
                value={branch}
                onChange={setBranch}
                options={[{ value: 'all', label: 'All branches' }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          live.data ? (
            <Empty
              title={tab === 'open' ? 'No open orders 🎉' : tab === 'mine' ? 'You have no orders' : 'Nothing delivered lately'}
              text={tab === 'mine' ? 'Take one from the Open tab.' : undefined}
            />
          ) : live.error ? undefined : (
            <Loading />
          )
        }
        renderItem={({ item: o }) => {
          const a = nextAction(o, me);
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
                    <Tag text={`${o.items?.length ?? 0} item${o.items?.length === 1 ? '' : 's'}`} />
                    {o.delivery_date && o.status !== 'delivered' ? <Tag text={`🚚 ${dayOnly(o.delivery_date)}`} /> : null}
                  </View>
                  {o.status === 'delivered' ? <Text style={st.meta}>Delivered {when(o.delivered_at)} by {o.taker?.full_name ?? '—'}</Text> : null}
                </View>
              </View>
              {a ? (
                <Btn
                  title={a.label}
                  kind={tab === 'open' ? 'primary' : 'soft'}
                  style={{ marginTop: 12 }}
                  busy={busy === o.id}
                  onPress={async () => {
                    setBusy(o.id);
                    const ok = await doAction(a);
                    await live.reload();
                    setBusy(null);
                    if (ok && tab === 'open') setTab('mine');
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
