import { Stack } from 'expo-router';
import { useNetworkState } from 'expo-network';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { AuthProvider, useAuth } from '@/lib/auth';
import { LiveEventsProvider } from '@/lib/live-events';
import { outboxJobs, syncOutbox } from '@/lib/outbox';
import { C } from '@/lib/theme';
import { t } from '@/lib/i18n';
import { LangRoot } from '@/components/Lang';
import { UpdateBanner } from '@/components/UpdateBanner';
import { PushPrompt } from '@/components/PushPrompt';
import { ownerLike } from '@/lib/types';

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <LangRoot>
        <Gate />
        <UpdateBanner />
      </LangRoot>
    </AuthProvider>
  );
}

function Gate() {
  const { ready, session, profile } = useAuth();
  const isOwner = !!session && ownerLike(profile?.role) && !!profile?.active;
  // employees use the owner screens, locked to their own branch
  const isEmployee = !!session && profile?.role === 'employee' && profile.active && !!profile.branch_id;
  const isManager = isOwner || isEmployee;
  const isWorker = !!session && profile?.role === 'worker' && profile.active;
  // the accountant: money only, look only
  const isAccountant = !!session && profile?.role === 'accountant' && profile.active;
  // 🚚 the delivery supervisor: chooses the drivers, nothing else
  const isDelivery = !!session && profile?.role === 'delivery' && profile.active;

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        <ActivityIndicator color={C.wine} />
      </View>
    );
  }

  return (
    <LiveEventsProvider>
      {isManager ? <OwnerSync /> : null}
      <PushPrompt signedIn={isManager || isWorker || isAccountant || isDelivery} />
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
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Protected guard={!isManager && !isWorker && !isAccountant && !isDelivery}>
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          <Stack.Screen name="login" options={{ title: t('Log in') }} />
        </Stack.Protected>
        <Stack.Protected guard={isManager}>
          <Stack.Screen name="(owner)" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={isWorker}>
          <Stack.Screen name="(worker)" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={isAccountant}>
          <Stack.Screen name="(accountant)" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={isDelivery}>
          <Stack.Screen name="(delivery)" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </LiveEventsProvider>
  );
}

// Uploads orders saved offline: on start, when the internet comes back, and every 20 seconds while some wait.
function OwnerSync() {
  const net = useNetworkState();
  const online = net.isInternetReachable ?? net.isConnected;
  useEffect(() => {
    if (online !== false) void syncOutbox();
  }, [online]);
  useEffect(() => {
    const t = setInterval(() => {
      if (outboxJobs().length) void syncOutbox();
    }, 20000);
    return () => clearInterval(t);
  }, []);
  return null;
}
