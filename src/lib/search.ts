// Search inside an order: everything the person can see on it (works offline, instantly).
// The client's phone is searched by the database (search_orders, 0017), never on the phone.
import { dayOnly } from './format';
import { t } from './i18n';
import { STATUS } from './theme';
import type { Order } from './types';

// lower case, no Arabic diacritics / tatweel, أ إ آ -> ا, ة -> ه, ى -> ي, ٠١٢ -> 012 (so typing is forgiving)
// Same rules as search_norm() in the database (0017).
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\s+/g, ' ')
    .trim();
}

// A name's "sound": its consonants, the same in Arabic and in English letters,
// so "Mona" finds "منى", "حداد" finds "Haddad", "Georges" finds "جورج", "Khalil" finds "خليل".
// Same rules as name_skel() in the database (0017).
const DIGRAPHS: [RegExp, string][] = [[/sh/g, 'S'], [/kh/g, 'K'], [/gh/g, 'G'], [/th/g, 'T'], [/dh/g, 'D'], [/ch/g, 'S'], [/ph/g, 'F']];
const SOUND: Record<string, string> = {
  S: 's', K: 'k', G: 'g', T: 't', D: 'd', F: 'f',
  b: 'b', c: 'k', d: 'd', f: 'f', g: 'j', h: 'h', j: 'j', k: 'k', l: 'l', m: 'm', n: 'n', p: 'b', q: 'k', r: 'r', s: 's', t: 't', v: 'f', x: 'k', z: 'z', '7': 'h', '5': 'k',
  ب: 'b', ت: 't', ث: 't', ج: 'j', ح: 'h', خ: 'k', د: 'd', ذ: 'z', ر: 'r', ز: 'z', س: 's', ش: 's', ص: 's', ض: 'd', ط: 't', ظ: 'z', غ: 'g', ف: 'f', ق: 'k', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h',
}; // vowels (a e i o u w y, ا و ي ع ء...) are left out
export function sound(word: string): string {
  let w = norm(word);
  for (const [re, to] of DIGRAPHS) w = w.replace(re, to);
  let out = '';
  for (const ch of w) {
    const c = SOUND[ch];
    if (c && c !== out[out.length - 1]) out += c; // "Haddad" = h-d, like "حداد"
  }
  return out;
}
// one typed word against a name: same start of the sound (at least 2 consonants)
function soundsLike(word: string, name: string): boolean {
  const q = sound(word);
  if (!q) return false;
  return norm(name)
    .split(' ')
    .some((n) => {
      const s = sound(n);
      if (q.length === 1) return s === q; // short names: "Ali" = "علي" exactly
      return s.length >= 2 && (s.startsWith(q) || (q.startsWith(s) && s.length >= 3));
    });
}

function haystack(o: Order): string {
  const parts: (string | null | undefined)[] = [
    o.order_no,
    o.order_no?.replace(/-0*/, ' '), // "RA-0012" also as "RA 12"
    o.client_name,
    o.title,
    o.notes,
    o.branch?.name,
    o.branch?.name ? t(o.branch.name) : null, // Arabic name too
    o.branch?.brand,
    o.taker?.full_name,
    o.driver?.name,
    STATUS[o.status] ? `${STATUS[o.status].label} ${t(STATUS[o.status].label)}` : o.status,
    o.delivery_date ? dayOnly(o.delivery_date) : null,
    o.factory_date ? dayOnly(o.factory_date) : null,
  ];
  for (const i of o.items ?? []) {
    parts.push(i.name, i.code, i.color, i.dimensions, i.custom_notes, i.factory?.name, i.factory?.name_ar, i.issue);
  }
  return norm(parts.filter(Boolean).join(' | '));
}

const cache = new WeakMap<Order, string>();
// every word must be found somewhere in the order ("perla grey" finds the grey Perla salon)
export function orderMatches(o: Order, q: string): boolean {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return true;
  let h = cache.get(o);
  if (h === undefined) {
    h = haystack(o);
    cache.set(o, h);
  }
  return words.every((w) => h!.includes(w) || soundsLike(w, o.client_name) || (!!o.driver?.name && soundsLike(w, o.driver.name)));
}

// which product matched (shown on the card: "🔎 Dining chairs × 6")
export function matchedProduct(o: Order, q: string): string | null {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return null;
  for (const i of o.items ?? []) {
    const h = norm([i.name, i.code, i.color, i.dimensions, i.custom_notes, i.factory?.name, i.factory?.name_ar].filter(Boolean).join(' '));
    if (words.some((w) => h.includes(w))) return i.name.split('\n')[0];
  }
  return null;
}
