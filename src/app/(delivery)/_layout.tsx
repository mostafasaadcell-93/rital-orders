import { Stack } from 'expo-router';
import { t } from '@/lib/i18n';
import { C } from '@/lib/theme';

// 🚚 the delivery supervisor: choose the driver of every order (all branches)
export default function DeliveryLayout() {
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
      <Stack.Screen name="dispatch" options={{ title: t('🚚 Drivers for orders') }} />
      <Stack.Screen name="dispatch/[id]" options={{ title: t('Order') }} />
    </Stack>
  );
}
