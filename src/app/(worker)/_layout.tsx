import { Stack } from 'expo-router';
import { C } from '@/lib/theme';
import { t } from '@/lib/i18n';

export default function WorkerLayout() {
  return (
    <Stack
      screenOptions={{
        headerTransparent: false,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: C.bg },
        headerTintColor: C.wine,
        headerTitleStyle: { color: C.ink, fontWeight: '700' },
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: C.bg },
      }}>
      <Stack.Screen name="jobs" options={{ title: t('Stock orders') }} />
      <Stack.Screen name="job/[id]" options={{ title: t('Order') }} />
      <Stack.Screen name="arrivals" options={{ title: t('📥 Warehouse arrivals') }} />
      <Stack.Screen name="arrivals/[id]" options={{ title: t('📥 Arrival') }} />
    </Stack>
  );
}
