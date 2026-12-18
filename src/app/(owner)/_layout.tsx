import { Stack } from 'expo-router';
import { C } from '@/lib/theme';
import { t } from '@/lib/i18n';

export default function OwnerLayout() {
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
      <Stack.Screen name="branches" options={{ title: t('Choose branch') }} />
      <Stack.Screen name="orders" />
      <Stack.Screen name="order/new" options={{ title: t('New order'), presentation: 'modal' }} />
      <Stack.Screen name="order/[id]" options={{ title: t('Order') }} />
      <Stack.Screen name="order/edit/[id]" options={{ title: t('Edit order'), presentation: 'modal' }} />
      <Stack.Screen name="workers" options={{ title: t('Team') }} />
      <Stack.Screen name="activity" options={{ title: t('Activity') }} />
      <Stack.Screen name="factories" options={{ title: t('Factories') }} />
      <Stack.Screen name="factory/[id]" options={{ title: t('Factory') }} />
      <Stack.Screen name="drivers" options={{ title: t('Drivers') }} />
      <Stack.Screen name="calendar" options={{ title: t('📅 Calendars') }} />
      <Stack.Screen name="sales" options={{ title: t('🧾 Order history') }} />
      <Stack.Screen name="deleted" options={{ title: t('🗑️ Deleted orders') }} />
      <Stack.Screen name="warehouse" options={{ title: t('📥 Warehouse arrivals') }} />
      <Stack.Screen name="warehouse/[id]" options={{ title: t('📥 Arrival') }} />
      <Stack.Screen name="driver/[id]" options={{ title: t('Driver') }} />
      <Stack.Screen name="account" options={{ title: t('My account') }} />
      <Stack.Screen name="order/pay/[id]" options={{ title: t('Record payment'), presentation: 'modal' }} />
    </Stack>
  );
}
