import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { BranchTag } from '@/components/order-bits';
import { Banner, Card, Chips, Empty, Loading } from '@/components/ui';
import { fetchActivity, OWNER_ALERT_KINDS, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { when } from '@/lib/format';
import { markActivitySeen } from '@/lib/unread';
import { C } from '@/lib/theme';
import type { ActivityItem } from '@/lib/types';

const TEXT: Record<string, { icon: string; label: string }> = {
  created: { icon: '🆕', label: 'Order created' },
  taken: { icon: '👷', label: 'Taken' },
  released: { icon: '↩️', label: 'Freed (no worker)' },
  pending: { icon: '🟡', label: 'Set to Pending' },
  in_stock: { icon: '📦', label: 'Received in stock' },
  delivered: { icon: '✅', label: 'Delivered' },
  edited: { icon: '✏️', label: 'Edited' },
};

type Filter = 'workers' | 'all';

export default function Activity() {
  const router = useRouter();
  const { profile } = useAuth();
  const [filter, setFilter] = useState<Filter>('workers');
  const live = useLive(() => fetchActivity(), [], 'activity');

  // opening this page = everything here is "seen"
  useFocusEffect(
    useCallback(() => {
      markActivitySeen();
    }, []),
  );

  const items = useMemo(() => {
    const all = live.data ?? [];
    if (filter === 'all') return all;
    return all.filter((e) => OWNER_ALERT_KINDS.includes(e.kind) && e.by_user !== profile?.id);
  }, [live.data, filter, profile?.id]);

  return (
    <FlatList
      data={items}
      keyExtractor={(e) => String(e.id)}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
      ListHeaderComponent={
        <View style={{ marginBottom: 14 }}>
          {live.error && !live.data ? <Banner tone="warn" text="No internet. Pull down to try again." /> : null}
          <Chips<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'workers', label: 'Workers’ updates' },
              { value: 'all', label: 'Everything' },
            ]}
          />
        </View>
      }
      ListEmptyComponent={live.data ? <Empty title="Nothing yet" text="Workers’ updates from all 3 branches show up here." /> : <Loading />}
      renderItem={({ item }) => <Row e={item} onPress={() => item.order && router.push(`/order/${item.order.id}`)} />}
    />
  );
}

function Row({ e, onPress }: { e: ActivityItem; onPress: () => void }) {
  const t = TEXT[e.kind] ?? { icon: '•', label: e.kind };
  return (
    <Card onPress={e.order ? onPress : undefined} style={{ paddingVertical: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
        <Text style={st.icon}>{t.icon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={st.line}>
            <Text style={st.no}>{e.order?.order_no ?? 'Deleted order'}</Text> · {t.label}
            {e.who?.full_name ? <Text style={{ color: C.wine }}> by {e.who.full_name}</Text> : null}
          </Text>
          {e.order ? <Text style={st.client}>{e.order.client_name}</Text> : null}
          <View style={st.meta}>
            {e.order ? <BranchTag id={e.order.branch_id} name={e.order.branch?.name} /> : null}
            <Text style={st.time}>{when(e.at)}</Text>
          </View>
        </View>
      </View>
    </Card>
  );
}

const st = StyleSheet.create({
  icon: { fontSize: 22, marginTop: 1 },
  line: { fontSize: 15, color: C.ink, fontWeight: '600', lineHeight: 21 },
  no: { color: C.wine, fontWeight: '800' },
  client: { fontSize: 14, color: C.muted, marginTop: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  time: { fontSize: 12, color: C.muted },
});
