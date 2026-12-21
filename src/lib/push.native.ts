// 🔔 Lock-screen notifications in the Android app (0034).
// Same exports as push.ts (the web version); Metro picks this file on Android / iOS.
// The phone's Expo push token is saved in push_tokens (kind 'expo'); the 'push' edge function
// sends to it through the Expo push service (Firebase behind it on Android).
import 'expo-sqlite/localStorage/install';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { getLang } from './i18n';
import { supabase } from './supabase';

export type PushState = 'unsupported' | 'needs-home-screen' | 'off' | 'on' | 'blocked';

const TOKEN_KEY = 'ro.push.token';
const ASKED_KEY = 'ro.push.asked';

// While the app is open, the in-app banners already show the news: keep it quiet, but in the list.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

let channelReady = false;
async function channel() {
  if (channelReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Orders',
    importance: AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#8C1C21',
  });
  channelReady = true;
}

/** The app never shows the web card; the phone's own prompt asks. */
export function pushState(): PushState {
  return 'unsupported';
}

let saved = '';

async function save(): Promise<PushState> {
  await channel();
  const projectId = (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ?? Constants.easConfig?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  const lang = getLang();
  if (saved !== token + lang) {
    const { error } = await supabase.rpc('save_push_token', {
      p_kind: 'expo',
      p_token: token,
      p_keys: null,
      p_lang: lang,
      p_platform: Platform.OS,
    });
    if (error) throw error;
    saved = token + lang;
  }
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // ignore
  }
  return 'on';
}

/** Ask the phone (Android 13+ shows its own "Allow notifications?") and save this phone. */
export async function turnOnPush(): Promise<PushState> {
  await channel(); // Android shows the prompt only once a channel exists
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return perm.canAskAgain ? 'off' : 'blocked';
  return save();
}

/** On start / language change: ask once per phone, then keep the token saved (quietly). */
export async function syncPush() {
  try {
    let asked = false;
    try {
      asked = localStorage.getItem(ASKED_KEY) === '1';
      localStorage.setItem(ASKED_KEY, '1');
    } catch {
      // ignore
    }
    const perm = await Notifications.getPermissionsAsync();
    if (perm.granted) await save();
    else if (!asked) await turnOnPush();
  } catch {
    // never bother the user about this
  }
}

/** Log out: this phone stops getting this person's alerts. */
export async function forgetPush() {
  saved = '';
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) await supabase.rpc('remove_push_token', { p_token: token });
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}
