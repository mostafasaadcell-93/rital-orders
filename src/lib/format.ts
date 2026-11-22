// 12-hour times, short dates, money. Written by hand so every phone shows the same thing.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function time12(d: Date): string {
  let h = d.getHours();
  const m = d.getMinutes();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}

export function shortDate(d: Date): string {
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function when(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay) return `Today, ${time12(d)}`;
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${time12(d)}`;
  return `${shortDate(d)}, ${time12(d)}`;
}

export function dayOnly(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return `${d} ${MONTHS[m - 1]} ${y}`;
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
