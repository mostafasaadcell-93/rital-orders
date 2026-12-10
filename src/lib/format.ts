// 12-hour times, short dates, money. Written by hand so every phone shows the same thing.
// Arabic or English follows the app language (PDFs pass 'en').
import { getLang, type Lang } from './i18n';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_AR = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const month = (i: number, lang: Lang) => (lang === 'ar' ? MONTHS_AR : MONTHS)[i];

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
  prices: Record<string, number>,
  discount: number,
  deliveryFee: number,
  deposit: number,
) {
  const subtotal = items.reduce((s, it) => s + it.qty * (prices[it.id] ?? 0), 0);
  const total = subtotal - discount + deliveryFee;
  return { subtotal, total, balance: total - deposit };
}
