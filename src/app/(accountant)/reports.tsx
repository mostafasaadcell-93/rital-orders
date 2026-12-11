// 📝 The accountant's reports: general notes that only the owner (and his supervisor) read.
// She sees when each one was read.
import { Stack } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { AccountantTabs } from '@/components/AccountantTabs';
import { LangToggle } from '@/components/Lang';
import { NoteModal } from '@/components/NoteModal';
import { Banner, Btn, Card, Empty, Loading } from '@/components/ui';
import { fetchReports, sendReport, useLive } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { when } from '@/lib/format';
import { t } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';

export default function Reports() {
  const { signOut } = useAuth();
  const live = useLive(fetchReports, [], 'acc-reports', 'staff_reports');
  const [writing, setWriting] = useState(false);
  const reports = live.data ?? [];

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: t('📝 Reports'),
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 4 }}>
              <LangToggle compact />
              <Pressable onPress={signOut} hitSlop={10}>
                <Text style={{ color: C.wine, fontWeight: '700' }}>{t('Log out')}</Text>
              </Pressable>
            </View>
          ),
        }}
      />
      <FlatList
        data={reports}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={live.refreshing} onRefresh={live.pullToRefresh} tintColor={C.wine} />}
        ListHeaderComponent={
          <>
            <AccountantTabs active="reports" />
            <Text style={st.sub}>{t('Write anything the owner should know: money that does not add up, a payment to check, something in the stock... Only the owner and the supervisor read these.')}</Text>
            <Btn title={t('📝 Write a report')} big style={{ marginBottom: 16 }} onPress={() => setWriting(true)} />
            {live.error ? <Banner tone="error" text={friendlyError(live.error)} /> : null}
            {!live.data && !live.error ? <Loading /> : null}
          </>
        }
        ListEmptyComponent={live.data ? <Empty title={t('No reports yet')} text={t('Your reports to the owner show up here.')} /> : undefined}
        renderItem={({ item: r }) => (
          <Card>
            <Text style={st.body}>{r.body}</Text>
            <View style={st.meta}>
              <Text style={st.time}>{when(r.created_at)}</Text>
              <Text style={[st.seen, !r.seen_at && { color: C.muted }]}>
                {r.seen_at ? t('✓ Read by the owner · {0}', [when(r.seen_at)]) : t('⏳ Not read yet')}
              </Text>
            </View>
          </Card>
        )}
      />
      {writing ? (
        <NoteModal
          title={t('📝 Report to the owner')}
          hint={t('Only the owner and the supervisor read it. You will see when it was read.')}
          label={t('Your report')}
          placeholder={t('e.g. RD-0002: the client says he paid $500 but it is not in the book.')}
          sendLabel={t('Send to owner')}
          onSend={async (m) => {
            await sendReport(m);
            await live.reload();
          }}
          onClose={() => setWriting(false)}
        />
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  sub: { fontSize: 14, color: C.muted, lineHeight: 20, marginBottom: 12 },
  body: { fontSize: 16, color: C.ink, lineHeight: 23 },
  meta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, gap: 8, flexWrap: 'wrap' },
  time: { fontSize: 12, color: C.muted },
  seen: { fontSize: 12, fontWeight: '700', color: '#1E7A43' },
});
