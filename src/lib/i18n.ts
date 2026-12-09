// Arabic / English. Arabic is the default on first launch.
// Usage: t('Log out')  or  t('Hi {0} 🔧', [name])
// The English text is the key; Arabic comes from ./i18n-ar (falls back to English if missing).
import 'expo-sqlite/localStorage/install';
import { I18nManager, Platform } from 'react-native';
import { AR } from './i18n-ar';

export type Lang = 'ar' | 'en';
const KEY = 'ro.lang';

function stored(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'en' || v === 'ar' ? v : 'ar';
  } catch {
    return 'ar';
  }
}

let current: Lang = stored();
const listeners = new Set<(l: Lang) => void>();

export const getLang = () => current;
export const isRTL = () => current === 'ar';

// Keeps English / numbers in their own order inside an Arabic sentence
// (otherwise "240 × 95 × 85 cm" shows as "cm 85 × 95 × 240"). Invisible marks.
export function iso(v: string | number | null | undefined): string {
  const s = v == null ? '' : String(v);
  return current === 'ar' && /[A-Za-z0-9]/.test(s) ? `\u2068${s}\u2069` : s;
}

export function t(en: string, params?: (string | number | null | undefined)[]): string {
  let out = current === 'ar' ? (AR[en] ?? en) : en;
  if (params) params.forEach((p, i) => (out = out.split(`{${i}}`).join(iso(p))));
  return out;
}

// singular / plural: tn(n, '1 item', '{0} items')  ({0} = n, then the extra params)
export function tn(n: number, one: string, many: string, params: (string | number | null | undefined)[] = []): string {
  return t(n === 1 ? one : many, [n, ...params]);
}

// Phones: also tell the system the layout direction (fully applied from the next app start;
// until then the root view's direction flips the screen right away).
function applyNativeDirection(l: Lang) {
  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined') {
      document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
      document.documentElement.lang = l;
    }
    return;
  }
  const rtl = l === 'ar';
  if (I18nManager.isRTL !== rtl) {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
  }
}
applyNativeDirection(current);

export function setLang(l: Lang) {
  if (l === current) return;
  current = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // storage full: still switch for this session
  }
  applyNativeDirection(l);
  listeners.forEach((fn) => fn(l));
}

export function onLangChange(fn: (l: Lang) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
