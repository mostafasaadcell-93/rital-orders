import { Stack } from 'expo-router';
import { C } from '@/lib/theme';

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
      <Stack.Screen name="branches" options={{ title: 'Choose branch' }} />
      <Stack.Screen name="orders" />
      <Stack.Screen name="order/new" options={{ title: 'New order', presentation: 'modal' }} />
      <Stack.Screen name="order/[id]" options={{ title: 'Order' }} />
      <Stack.Screen name="order/edit/[id]" options={{ title: 'Edit order', presentation: 'modal' }} />
      <Stack.Screen name="workers" options={{ title: 'Team' }} />
      <Stack.Screen name="activity" options={{ title: 'Activity' }} />
      <Stack.Screen name="factories" options={{ title: 'Factories' }} />
      <Stack.Screen name="factory/[id]" options={{ title: 'Factory' }} />
      <Stack.Screen name="account" options={{ title: 'My account' }} />
      <Stack.Screen name="order/pay/[id]" options={{ title: 'Record payment', presentation: 'modal' }} />
    </Stack>
  );
}
