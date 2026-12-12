// 12-hour times, short dates, money. Written by hand so every phone shows the same thing.
// Arabic or English follows the app language (PDFs pass 'en').
import { getLang, type Lang } from './i18n';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_AR = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const month = (i: number, lang: Lang) => (lang === 'ar' ? MONTHS_AR : MONTHS)[i];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_AR = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_LONG_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
// calendar words: "December 2026", "Mon", "Friday 18 Dec 2026"
export const monthYear = (y: number, m: number, lang: Lang = getLang()) => `${(lang === 'ar' ? MONTHS_AR : MONTHS_LONG)[m]} ${y}`;
export const weekdayShort = (d: number, lang: Lang = getLang()) => (lang === 'ar' ? DAYS_AR : DAYS)[d];
export function longDay(isoDate: string, lang: Lang = getLang()): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  return `${(lang === 'ar' ? DAYS_LONG_AR : DAYS_LONG)[wd]} ${d} ${month(m - 1, lang)} ${y}`;
}

export function time12(d: Date, lang: Lang = getLang()): string {
  let h = d.getHours();
  const m = d.getMinutes();
  const ap = lang === 'ar' ? (h >= 12 ? 'م' : 'ص') : h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}

export function shortDate(d: Date, lang: Lang = getLang()): string {
  return `${d.getDate()} ${month(d.getMonth(), lang)} ${d.getFullYear()}`;
}

export function when(iso: string | null | undefined): string {
  const ar = getLang() === 'ar';
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  const comma = ar ? '،' : ',';
  if (sameDay) return `${ar ? 'اليوم' : 'Today'}${comma} ${time12(d)}`;
  if (d.toDateString() === y.toDateString()) return `${ar ? 'أمس' : 'Yesterday'}${comma} ${time12(d)}`;
  return `${shortDate(d)}${comma} ${time12(d)}`;
}

// "Today" / "Yesterday" / "9 Dec 2026" (History headers)
export function dayLabel(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const now = new Date();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  const ar = getLang() === 'ar';
  if (d.toDateString() === now.toDateString()) return ar ? 'اليوم' : 'Today';
  if (d.toDateString() === y.toDateString()) return ar ? 'أمس' : 'Yesterday';
  return shortDate(d);
}

export function dayOnly(isoDate: string | null | undefined, lang: Lang = getLang()): string {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return `${d} ${month(m - 1, lang)} ${y}`;
}

export const num = (s: string | number | null | undefined): number => {
  const n = typeof s === 'number' ? s : parseFloat(String(s ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export function money(n: number, currency = 'USD'): string {
  const sign = n < 0 ? '-' : '';
  const v = Math.abs(n);
  const fixed = Number.isInteger(v) ? String(v) : v.toFixed(2);
  const [a, b] = fixed.split('.');
  const withCommas = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sym = currency === 'USD' ? '$' : currency + ' ';
  return `${sign}${sym}${withCommas}${b ? '.' + b : ''}`;
}

export function totals(
  items: { id: string; qty: number }[],
  priv: { total?: number | null; item_prices?: Record<string, number> | null } | null | undefined,
  discount: number,
  deliveryFee: number,
  deposit: number,
) {
  const subtotal = productsTotal(priv, items);
  const total = subtotal - discount + deliveryFee;
  return { subtotal, total, balance: total - deposit };
}

// the price of all the products: the ONE total typed when creating the order (since 0024),
// or, for old orders, the per-product prices added up
export function productsTotal(
  priv: { total?: number | string | null; item_prices?: Record<string, number> | null } | null | undefined,
  items: { id: string; qty: number }[],
): number {
  if (priv?.total !== null && priv?.total !== undefined && priv.total !== '') return Number(priv.total);
  const prices = priv?.item_prices ?? {};
  return items.reduce((s, it) => s + it.qty * Number(prices[it.id] ?? 0), 0);
}

// ---------- typed dates: DD-MM-YYYY on screen, YYYY-MM-DD in the database ----------
// "13122026" -> "13-12-2026": the dashes are typed for you. Deleting never gets stuck on a dash.
export function maskDmy(typed: string, prev = ''): string {
  const digits = typed
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)) // Arabic digits too
    .replace(/\D/g, '')
    .slice(0, 8);
  const deleting = typed.length < prev.length;
  let out = digits.slice(0, 2);
  if (digits.length > 2 || (digits.length === 2 && !deleting)) out += '-';
  out += digits.slice(2, 4);
  if (digits.length > 4 || (digits.length === 4 && !deleting)) out += '-';
  out += digits.slice(4, 8);
  return out;
}
// "13-12-2026" -> "2026-12-13", or null if it isn't a real day yet
export function dmyToIso(s: string): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  if (y < 2000 || y > 2100 || dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}
// "2026-12-13" -> "13-12-2026"
export function isoToDmy(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}
