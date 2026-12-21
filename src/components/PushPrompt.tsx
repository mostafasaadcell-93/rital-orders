// 🔔 "Turn on notifications" card (web app: iPhone Home Screen app + browsers).
// iPhone in Safari first needs "Add to Home Screen"; this card explains it.
// Once on, it stays quiet and keeps the phone saved (also after a language change).
import 'expo-sqlite/localStorage/install';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onLangChange, t } from '@/lib/i18n';
import { pushState, syncPush, turnOnPush, type PushState } from '@/lib/push';
import { C } from '@/lib/theme';
import { NativePush } from './NativePush';

const LATER_KEY = 'ro.push.later';
const LATER_DAYS = 3;

function laterActive() {
  try {
    const v = Number(localStorage.getItem(LATER_KEY) || 0);
    return v > 0 && Date.now() - v < LATER_DAYS * 86400000;
  } catch {
    return false;
  }
}

export function PushPrompt({ signedIn }: { signedIn: boolean }) {
  if (!signedIn) return null;
  if (Platform.OS !== 'web') return <NativePush />;
  return <WebPushPrompt />;
}

function WebPushPrompt() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<PushState>(() => pushState());
  const [hidden, setHidden] = useState(() => laterActive());
  const [busy, setBusy] = useState(false);

  // keep this phone saved; follow the language; a tapped notification opens its screen
  useEffect(() => {
    void syncPush();
    const off = onLangChange(() => void syncPush());
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'open' && typeof e.data.url === 'string') router.push(e.data.url);
    };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => {
      off?.();
      navigator.serviceWorker?.removeEventListener('message', onMsg);
    };
  }, [router]);

  if (hidden || (state !== 'off' && state !== 'needs-home-screen')) return null;

  const later = () => {
    try {
      localStorage.setItem(LATER_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    setHidden(true);
  };

  return (
    <View pointerEvents="box-none" style={[st.wrap, { bottom: insets.bottom + 96 }]}>
      <View style={st.card}>
        <Text style={st.title}>{t('🔔 Get notifications on this phone')}</Text>
        {state === 'needs-home-screen' ? (
          <Text style={st.text}>
            {t('On iPhone: tap the Share button ⬆️ in Safari, then "Add to Home Screen". Open the app from the Home Screen and turn notifications on there.')}
          </Text>
        ) : (
          <Text style={st.text}>{t('New orders, permission requests and answers, warehouse and delivery news, even when the app is closed.')}</Text>
        )}
        <View style={st.row}>
          <Pressable onPress={later} style={st.later} accessibilityRole="button">
            <Text style={st.laterTxt}>{t('Later')}</Text>
          </Pressable>
          {state === 'off' ? (
            <Pressable
              style={[st.on, busy && { opacity: 0.6 }]}
              disabled={busy}
              accessibilityRole="button"
              onPress={async () => {
                setBusy(true);
                try {
                  setState(await turnOnPush());
                } catch {
                  setState(pushState());
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Text style={st.onTxt}>{busy ? t('Turning on...') : t('Turn on')}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center', zIndex: 40 },
  card: { width: '100%', maxWidth: 520, backgroundColor: C.white, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: C.line,
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
  title: { fontSize: 16, fontWeight: '800', color: C.ink },
  text: { fontSize: 14, color: C.muted, marginTop: 6, lineHeight: 20 },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 12 },
  later: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', borderRadius: 12 },
  laterTxt: { color: C.muted, fontWeight: '700', fontSize: 15 },
  on: { backgroundColor: C.wine, paddingHorizontal: 22, minHeight: 44, justifyContent: 'center', borderRadius: 12 },
  onTxt: { color: C.white, fontWeight: '800', fontSize: 15 },
});
