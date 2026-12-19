// 🔔 Lock-screen notifications (0034).
// Web (iPhone Home Screen app + browsers): Web Push through public/sw.js.
// Android app: comes with the next Play build (expo-notifications needs native code).
import { Platform } from 'react-native';
import { getLang } from './i18n';
import { supabase } from './supabase';

// public half of the Web Push key pair (the private half lives only in the 'push' edge function)
const VAPID_PUBLIC_KEY =
  process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY || 'BG3QxjDwQMd0e5Rl0Q_44H7Zf3Irh64AXERz8rtDoTtcI-NvfBqmBEt7wvfF1kSdtRJ7sSzEyqEwPOelAzI0BVE';

export type PushState =
  | 'unsupported' // this browser / app can't get notifications
  | 'needs-home-screen' // iPhone Safari: add to Home Screen first
  | 'off' // can ask
  | 'on'
  | 'blocked'; // the person said no in the phone settings

const isWeb = Platform.OS === 'web';

function isIOS() {
  if (!isWeb || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document);
}
function isStandalone() {
  if (!isWeb || typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
function webSupported() {
  return isWeb && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function pushState(): PushState {
  if (!isWeb) return 'unsupported';
  if (isIOS() && !isStandalone()) return 'needs-home-screen';
  if (!webSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission === 'granted') return 'on';
  return 'off';
}

function keyBytes(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration('/');
  return existing ?? navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

let saved = ''; // last endpoint+lang saved this session

async function saveWeb(sub: PushSubscription) {
  const j = sub.toJSON() as { endpoint: string; keys?: { p256dh: string; auth: string } };
  const lang = getLang();
  if (saved === j.endpoint + lang) return;
  const { error } = await supabase.rpc('save_push_token', {
    p_kind: 'web',
    p_token: j.endpoint,
    p_keys: j.keys ?? null,
    p_lang: lang,
    p_platform: isIOS() ? 'ios-web' : 'web',
  });
  if (error) throw error;
  saved = j.endpoint + lang;
}

/** Ask (must run from a tap) and save this phone. */
export async function turnOnPush(): Promise<PushState> {
  if (pushState() !== 'off' && pushState() !== 'on') return pushState();
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }));
  await saveWeb(sub);
  return 'on';
}

/** On start / language change: keep this phone's subscription saved (quietly). */
export async function syncPush() {
  try {
    if (pushState() !== 'on') return;
    const reg = await registration();
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }));
    await saveWeb(sub);
  } catch {
    // never bother the user about this
  }
}

/** Log out: this phone stops getting this person's alerts. */
export async function forgetPush() {
  saved = '';
  try {
    if (!webSupported()) return;
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await supabase.rpc('remove_push_token', { p_token: sub.endpoint });
  } catch {
    // ignore
  }
}
