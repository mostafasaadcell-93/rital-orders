// Search inside an order: everything the person can see on it (works offline, instantly).
// The client's phone is searched by the database (search_orders, 0017), never on the phone.
import { dayOnly } from './format';
import { t } from './i18n';
import { STATUS } from './theme';
import type { Order } from './types';

// lower case, no Arabic diacritics / tatweel, أ إ آ -> ا, ة -> ه, ى -> ي (so typing is forgiving)
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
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
  return words.every((w) => h!.includes(w));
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
