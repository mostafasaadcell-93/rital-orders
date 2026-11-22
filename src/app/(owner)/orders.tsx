import { Redirect, Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { Banner, Btn, Card, Chips, Empty, Loading, Photo, StatusPill, Tag, usePhotoUrls } from '@/components/ui';
import { cachedBranches, fetchBranchOrders, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { when } from '@/lib/format';
import { useOutbox } from '@/lib/outbox';
import { C, R } from '@/lib/theme';
import type { Order, OrderStatus } from '@/lib/types';

type Filter = 'all' | OrderStatus;

export default function Orders() {
  const router = useRouter();
  const { branchId } = useAuth();
  const branch = cachedBranches().find((b) => b.id === branchId);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const live = useLive(() => (branchId ? fetchBranchOrders(branchId) : Promise.resolve([] as Order[])), [branchId], `owner-${branchId}`);
  const waiting = useOutbox().filter((j) => j.draft.branch_id === branchId);

  const orders = useMemo(() => live.data ?? [], [live.data]);
  const counts = useMemo(() => {
    const c = { all: orders.length, pending: 0, in_stock: 0, delivered: 0 };
    orders.forEach((o) => c[o.status]++);
    return c;
  }, [orders]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return orders.filter(
      (o) =>
        (filter === 'all' || o.status === filter) &&
        (!s || `${o.order_no} ${o.client_name} ${o.title} ${o.taker?.full_name ?? ''}`.toLowerCase().includes(s)),
    );
  }, [orders, filter, q]);

  const thumbs = usePhotoUrls(shown.slice(0, 40).map((o) => o.items?.[0]?.photos[0]).filter((p): p is string => !!p));

  if (!branchId) return <Redirect href="/branches" />;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: branch?.name ?? 'Orders',
          headerLeft: () => (
            <Pressable onPress={() => router.replace('/branches')} hitSlop={10}>
              <Text style={st.headBtn}>⇄ Branch</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={() => router.push('/workers')} hitSlop={10}>
              <Text style={st.headBtn}>👥</Text>
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={shown}
        keyExtractor={(o) => o.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <View>
            {live.error && !live.data ? <Banner tone="warn" text="No internet: showing what is saved on this phone." /> : null}
            {waiting.map((j) => (
              <Card key={j.draft.id} style={st.waiting} onPress={() => router.push(`/order/edit/${j.draft.id}`)}>
                <Text style={st.waitTitle}>⏳ Waiting for internet</Text>
                <Text style={st.client}>{j.draft.client_name || 'No name'}</Text>
                <Text style={st.title}>{j.draft.title}</Text>
                <Text style={st.meta}>Saved on this phone {when(j.savedAt)} · uploads by itself</Text>
              </Card>
            ))}
            <TextInput value={q} onChangeText={setQ} placeholder="Search client, order no, worker..." placeholderTextColor="#A9A1A0" style={st.search} />
            <Chips<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `All ${counts.all}` },
                { value: 'pending', label: `Pending ${counts.pending}` },
                { value: 'in_stock', label: `In Stock ${counts.in_stock}` },
                { value: 'delivered', label: `Delivered ${counts.delivered}` },
              ]}
            />
            <View style={{ height: 14 }} />
          </View>
        }
        ListEmptyComponent={
          live.data ? (
            <Empty title={orders.length ? 'Nothing matches' : 'No orders yet'} text={orders.length ? undefined : 'Tap "New order" to create the first one.'} />
          ) : (
            <Loading />
          )
        }
        renderItem={({ item: o }) => <OrderRow o={o} thumb={thumbs[o.items?.[0]?.photos[0] ?? '']} onPress={() => router.push(`/order/${o.id}`)} />}
      />
      <View style={st.fabWrap}>
        <Btn title="＋ New order" big onPress={() => router.push('/order/new')} />
      </View>
    </View>
  );
}

function OrderRow({ o, thumb, onPress }: { o: Order; thumb?: string; onPress: () => void }) {
  const first = o.items?.[0]?.photos[0];
  return (
    <Card onPress={onPress}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Photo uri={thumb} cacheKey={first} size={64} />
        <View style={{ flex: 1 }}>
          <View style={st.top}>
            <Text style={st.no}>{o.order_no}</Text>
            <StatusPill status={o.status} />
          </View>
          <Text style={st.client}>{o.client_name}</Text>
          <Text style={st.title} numberOfLines={1}>
            {o.title}
          </Text>
          <View style={[st.top, { marginTop: 6 }]}>
            {o.status === 'delivered' ? (
              <Tag text={`✓ ${o.taker?.full_name ?? 'Delivered'}`} color="#1E7A43" bg="#E2F4E9" />
            ) : o.taker ? (
              <Tag text={`👷 ${o.taker.full_name}`} color={C.ink} bg={C.sandSoft} />
            ) : (
              <Tag text="Not taken yet" />
            )}
            <Text style={st.meta}>{when(o.updated_at)}</Text>
          </View>
        </View>
      </View>
    </Card>
  );
}

const st = StyleSheet.create({
  headBtn: { color: C.wine, fontWeight: '700', fontSize: 15, paddingHorizontal: 4 },
  search: { borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, marginBottom: 12, color: C.ink },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  no: { fontWeight: '800', color: C.wine, fontSize: 14, letterSpacing: 0.5 },
  client: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 4 },
  title: { fontSize: 14, color: C.muted, marginTop: 1 },
  meta: { fontSize: 12, color: C.muted },
  waiting: { backgroundColor: '#FFFBF2', borderColor: '#F1D9A6' },
  waitTitle: { fontWeight: '800', color: '#8A5A00', marginBottom: 2 },
  fabWrap: { position: 'absolute', left: 16, right: 16, bottom: 28 },
});
