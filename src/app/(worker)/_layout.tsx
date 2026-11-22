import { Stack } from 'expo-router';
import { C } from '@/lib/theme';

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
      <Stack.Screen name="jobs" options={{ title: 'Stock orders' }} />
      <Stack.Screen name="job/[id]" options={{ title: 'Order' }} />
    </Stack>
  );
}
