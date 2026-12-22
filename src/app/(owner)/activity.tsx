import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { AccessRequests } from '@/components/EditAccess';
import { BranchTag } from '@/components/order-bits';
import { Banner, Card, Chips, Empty, Loading } from '@/components/ui';
import { fetchActivity, fetchReports, markReportsSeen, OWNER_ALERT_KINDS, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { when } from '@/lib/format';
import { markActivitySeen } from '@/lib/unread';
import { C } from '@/lib/theme';
import { ownerLike, type ActivityItem, type StaffReport } from '@/lib/types';
import { eventText } from '@/lib/event-text';
import { t } from '@/lib/i18n';

type Filter = 'workers' | 'all' | 'reports';

export default function Activity() {
  const router = useRouter();
  const { profile } = useAuth();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const isOwner = ownerLike(profile?.role);
  const [filter, setFilter] = useState<Filter>(tab === 'reports' && isOwner ? 'reports' : 'workers');
  const live = useLive(() => fetchActivity(), [], 'activity');
  // the accountant's reports (owner + supervisor only)
  const reports = useLive(() => (isOwner ? fetchReports().catch(() => [] as StaffReport[]) : Promise.resolve([] as StaffReport[])), [isOwner], 'reports', 'staff_reports');
  const unseen = (reports.data ?? []).filter((r) => !r.seen_at).length;
  // looking at the reports = they're read (the accountant sees "✓ Read")
  useEffect(() => {
    if (filter === 'reports' && unseen) markReportsSeen().catch(() => {});
  }, [filter, unseen]);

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

  const chips = (
    <Chips<Filter>
      value={filter}
      onChange={setFilter}
      options={[
        { value: 'workers', label: t('Workers’ updates') },
        { value: 'all', label: t('Everything') },
        ...(isOwner ? [{ value: 'reports' as Filter, label: unseen ? t('📝 Reports ({0} new)', [unseen]) : t('📝 Reports') }] : []),
      ]}
    />
  );

  if (filter === 'reports') {
    return (
      <FlatList
        data={reports.data ?? []}
        keyExtractor={(r) => `r${r.id}`}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={reports.refreshing} onRefresh={reports.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <View style={{ marginBottom: 14 }}>
            <AccessRequests showOrder />
          {chips}
          </View>
        }
        ListEmptyComponent={reports.data ? <Empty title={t('No reports yet')} text={t('Reports from the accountant, and the worker’s reports about drivers, show up here. Only you and the supervisor see them.')} /> : <Loading />}
        renderItem={({ item: r }) => (
          <Card
            onPress={r.order ? () => router.push(`/order/${r.order!.id}`) : undefined}
            style={!r.seen_at ? { borderColor: C.wine, borderWidth: 1.5 } : undefined}>
            <Text style={st.line}>
              {r.driver_id ? '🚚 ' : '📝 '}
              <Text style={st.no}>{r.who?.full_name ?? '—'}</Text>
              {r.driver_id ? ' · ' + t('about driver {0}', [r.driver?.name ?? '—']) : ''}
              {r.order?.order_no ? <Text style={st.no}>{' · ' + r.order.order_no}</Text> : null}
            </Text>
            <Text style={st.report}>{r.body}</Text>
            <Text style={[st.time, { marginTop: 8 }]}>{when(r.created_at)}</Text>
          </Card>
        )}
      />
    );
  }

  return (
    <FlatList
      data={items}
      keyExtractor={(e) => String(e.id)}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
      ListHeaderComponent={
        <View style={{ marginBottom: 14 }}>
          {live.error && !live.data ? <Banner tone="warn" text={t('No internet. Pull down to try again.')} /> : null}
          <AccessRequests showOrder />
          {isOwner ? (
            <Pressable onPress={() => router.push('/deleted')} style={st.trashLink} accessibilityRole="button">
              <Text style={st.trashTxt}>{t('🗑️ Deleted orders')}</Text>
              <Text style={st.trashArrow}>›</Text>
            </Pressable>
          ) : null}
          {chips}
        </View>
      }
      ListEmptyComponent={live.data ? <Empty title={t('Nothing yet')} text={t('Workers’ updates (every product received, problems, deliveries) show up here.')} /> : <Loading />}
      renderItem={({ item }) => <Row e={item} onPress={() => item.order && router.push(`/order/${item.order.id}`)} />}
    />
  );
}

function Row({ e, onPress }: { e: ActivityItem; onPress: () => void }) {
  const ev = eventText(e);
  return (
    <Card onPress={e.order ? onPress : undefined} style={{ paddingVertical: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
        <Text style={st.icon}>{ev.icon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={st.line}>
            <Text style={st.no}>{e.order?.order_no ?? t('Deleted order')}</Text> · {ev.label}
            {e.who?.full_name ? <Text style={{ color: C.wine }}>{' ' + t('by {0}', [e.who.full_name])}</Text> : null}
          </Text>
          {ev.note ? <Text style={st.note}>“{ev.note}”</Text> : null}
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
  note: { fontSize: 14, color: C.danger, marginTop: 3, lineHeight: 19 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  time: { fontSize: 12, color: C.muted },
  report: { fontSize: 16, color: C.ink, lineHeight: 23, marginTop: 6 },
  trashLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.stone, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 12, minHeight: 44 },
  trashTxt: { fontWeight: '700', color: C.ink, fontSize: 15 },
  trashArrow: { fontSize: 22, color: C.muted, fontWeight: '700' },
});
