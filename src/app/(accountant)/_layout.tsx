import { Stack } from 'expo-router';
import { C } from '@/lib/theme';
import { t } from '@/lib/i18n';

// The accountant: one screen, money only, look only.
export default function AccountantLayout() {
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
      <Stack.Screen name="money" options={{ title: t('💰 Money') }} />
      <Stack.Screen name="stock" options={{ title: t('📦 Stock') }} />
      <Stack.Screen name="reports" options={{ title: t('📝 Reports') }} />
      <Stack.Screen name="stock-order/[id]" options={{ title: t('Order') }} />
      <Stack.Screen name="wh" options={{ title: t('📥 Warehouse arrivals') }} />
      <Stack.Screen name="wh/[id]" options={{ title: t('📥 Arrival') }} />
    </Stack>
  );
}
