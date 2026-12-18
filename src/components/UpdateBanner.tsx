// ✨ Phone app updates (EAS Update): a new version downloads in the background,
// then this bar offers a one-tap restart. Nothing on the web app (it updates by itself).
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/lib/i18n';
import { C } from '@/lib/theme';

export function UpdateBanner() {
  if (Platform.OS === 'web' || !Updates.isEnabled) return null;
  return <NativeUpdateBanner />;
}

function NativeUpdateBanner() {
  const { isUpdatePending } = Updates.useUpdates();
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();

  // the app often stays open for days: look again each time it comes back to the front
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      Updates.checkForUpdateAsync()
        .then((r) => (r.isAvailable ? Updates.fetchUpdateAsync() : null))
        .catch(() => {});
    });
    return () => sub.remove();
  }, []);

  if (!isUpdatePending) return null;
  return (
    <View pointerEvents="box-none" style={[st.wrap, { bottom: insets.bottom + 90 }]}>
      <Pressable
        style={st.bar}
        disabled={busy}
        onPress={() => {
          setBusy(true);
          Updates.reloadAsync().catch(() => setBusy(false));
        }}
      >
        <Text style={st.txt}>{busy ? t('Restarting...') : t('✨ New version ready · Tap to restart')}</Text>
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50 },
  bar: { backgroundColor: C.wine, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 999, minHeight: 44, justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  txt: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
