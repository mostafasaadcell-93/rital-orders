// The order sheet layout (pure HTML, no app code, so it can be previewed anywhere).
import { dayOnly, money, shortDate, totals } from './format';
import type { Order, OrderPrivate } from './types';

export const RITAL_LOGO_SVG = `<svg viewBox="0 0 96 32" xmlns="http://www.w3.org/2000/svg"><circle cx="16" cy="16" r="15" fill="#8C1C21"/><g fill="#fff"><rect x="7" y="11" width="18" height="3" rx="1"/><rect x="9" y="14" width="2.2" height="9"/><rect x="20.8" y="14" width="2.2" height="9"/><rect x="9" y="18" width="14" height="1.6"/></g><circle cx="48" cy="16" r="15" fill="#7B7777"/><g fill="#fff"><rect x="41" y="8.5" width="14" height="9" rx="2"/><rect x="37.5" y="13.5" width="4.5" height="9" rx="1.5"/><rect x="54" y="13.5" width="4.5" height="9" rx="1.5"/><rect x="41" y="17" width="14" height="4.5" rx="1"/><rect x="39" y="22.5" width="1.6" height="2.5"/><rect x="55.4" y="22.5" width="1.6" height="2.5"/></g><circle cx="80" cy="16" r="15" fill="#8C1C21"/><g fill="none" stroke="#fff" stroke-width="1.6"><rect x="72.5" y="8" width="15" height="15" rx="1.2"/><path d="M72.5 13h15M72.5 18h15"/></g><g fill="#fff"><rect x="79" y="10" width="2" height="1.2" rx=".6"/><rect x="79" y="15" width="2" height="1.2" rx=".6"/><rect x="79" y="20" width="2" height="1.2" rx=".6"/><rect x="73.5" y="23" width="1.6" height="2.5"/><rect x="84.9" y="23" width="1.6" height="2.5"/></g></svg>`;

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]!);

export function orderSheetHtml(order: Order, priv: OrderPrivate | null, photos: Record<string, string>): string {
  const items = order.items ?? [];
  const prices = priv?.item_prices ?? {};
  const cur = priv?.currency ?? 'USD';
  const t = totals(items, prices, priv?.discount ?? 0, priv?.delivery_fee ?? 0, priv?.deposit ?? 0);
  const brand = order.branch?.brand ?? 'Rital Furniture';
  const isRital = /rital/i.test(brand);

  const rows = items
    .map((it, i) => {
      const photo = it.photos[0] && photos[it.photos[0]];
      const unit = prices[it.id] ?? 0;
      const details = [
        it.code && `<span class="k">Code</span> ${esc(it.code)}`,
        it.color && `<span class="k">Color</span> ${esc(it.color)}`,
        it.dimensions && `<span class="k">Size</span> ${esc(it.dimensions)}`,
        it.custom_notes && `<span class="k">Special</span> ${esc(it.custom_notes)}`,
      ]
        .filter(Boolean)
        .join('<br>');
      return `<tr>
        <td class="n">${i + 1}</td>
        <td class="ph">${photo ? `<img src="${photo}">` : '<div class="noph"></div>'}</td>
        <td><b>${esc(it.name)}</b>${details ? `<div class="det">${details}</div>` : ''}</td>
        <td class="c">${it.qty}</td>
        <td class="r">${money(unit, cur)}</td>
        <td class="r"><b>${money(unit * it.qty, cur)}</b></td>
      </tr>`;
    })
    .join('');

  const line = (label: string, v: string, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${v}</td></tr>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Inter, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #231D1D; font-size: 11.5px; margin: 0; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #8C1C21; padding-bottom: 12px; }
  .logo svg { width: 120px; height: 40px; display: block; }
  .brand { font-weight: 800; letter-spacing: .14em; color: #8C1C21; font-size: 17px; margin-top: 6px; }
  .tag { color: #7B7777; font-size: 10.5px; margin-top: 2px; }
  .doc { text-align: right; }
  .doc h1 { margin: 0; font-size: 22px; letter-spacing: .08em; color: #231D1D; }
  .doc .no { font-size: 15px; font-weight: 700; color: #8C1C21; margin-top: 4px; }
  .doc .meta { color: #6F6866; margin-top: 4px; line-height: 1.5; }
  .boxes { display: flex; gap: 12px; margin: 14px 0; }
  .box { flex: 1; background: #F6F2F1; border-radius: 8px; padding: 10px 12px; }
  .box h3 { margin: 0 0 6px; font-size: 10px; letter-spacing: .12em; color: #8C1C21; text-transform: uppercase; }
  .box div { line-height: 1.55; }
  table.items { width: 100%; border-collapse: collapse; }
  table.items th { background: #8C1C21; color: #fff; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; padding: 7px 6px; text-align: left; }
  table.items td { border-bottom: 1px solid #ECE5E3; padding: 8px 6px; vertical-align: top; }
  table.items tr { page-break-inside: avoid; }
  td.n { width: 22px; color: #7B7777; }
  td.ph { width: 76px; }
  td.ph img, .noph { width: 70px; height: 56px; object-fit: cover; border-radius: 5px; background: #F6F2F1; display: block; }
  td.c { text-align: center; width: 40px; } table.items td.r, table.items th.r { text-align: right; white-space: nowrap; }
  .det { color: #6F6866; margin-top: 3px; line-height: 1.5; } .k { color: #8C1C21; font-weight: 600; }
  .sum { display: flex; justify-content: space-between; gap: 18px; margin-top: 14px; page-break-inside: avoid; }
  .notes { flex: 1; color: #6F6866; line-height: 1.55; }
  .notes h3 { margin: 0 0 4px; font-size: 10px; letter-spacing: .12em; color: #8C1C21; text-transform: uppercase; }
  table.tot { width: 250px; border-collapse: collapse; }
  table.tot td { padding: 4px 0; } table.tot td:last-child { text-align: right; font-weight: 600; }
  table.tot tr.big td { border-top: 2px solid #231D1D; padding-top: 7px; font-size: 14px; font-weight: 800; }
  table.tot tr.due td { background: #F8EDED; color: #8C1C21; font-weight: 800; font-size: 13px; padding: 6px 8px; }
  .sign { display: flex; gap: 40px; margin-top: 34px; page-break-inside: avoid; }
  .sign div { flex: 1; border-top: 1px solid #231D1D; padding-top: 5px; color: #6F6866; font-size: 10.5px; }
  .foot { margin-top: 22px; text-align: center; color: #7B7777; font-size: 10px; border-top: 1px solid #ECE5E3; padding-top: 8px; }
</style></head><body>
  <div class="top">
    <div>
      ${isRital ? `<div class="logo">${RITAL_LOGO_SVG}</div>` : ''}
      <div class="brand">${esc(brand.toUpperCase())}</div>
      <div class="tag">${isRital ? 'Everything your home deserves · ' : ''}${esc(order.branch?.name ?? '')}</div>
    </div>
    <div class="doc">
      <h1>ORDER</h1>
      <div class="no">${esc(order.order_no ?? 'Not synced yet')}</div>
      <div class="meta">Date: ${shortDate(new Date(order.created_at))}${order.delivery_date ? `<br>Delivery: ${dayOnly(order.delivery_date)}` : ''}</div>
    </div>
  </div>

  <div class="boxes">
    <div class="box"><h3>Client</h3><div>
      <b>${esc(order.client_name)}</b>
      ${priv?.client_phone ? `<br>${esc(priv.client_phone)}` : ''}
      ${priv?.client_address ? `<br>${esc(priv.client_address)}` : ''}
    </div></div>
    <div class="box"><h3>Order</h3><div>
      ${esc(order.title)}
      ${priv?.payment_method ? `<br>Payment: ${esc(priv.payment_method)}` : ''}
    </div></div>
  </div>

  <table class="items">
    <thead><tr><th>#</th><th>Photo</th><th>Item</th><th style="text-align:center">Qty</th><th class="r">Unit</th><th class="r">Total</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6">No items</td></tr>'}</tbody>
  </table>

  <div class="sum">
    <div class="notes">
      ${order.notes ? `<h3>Notes</h3>${esc(order.notes).replace(/\n/g, '<br>')}<br><br>` : ''}
      <h3>Terms</h3>
      Delivery dates depend on the factory. Custom sizes and colors are made to order.
      The balance is due on delivery.
    </div>
    <table class="tot">
      ${line('Subtotal', money(t.subtotal, cur))}
      ${priv?.discount ? line('Discount', '-' + money(priv.discount, cur)) : ''}
      ${priv?.delivery_fee ? line('Delivery', money(priv.delivery_fee, cur)) : ''}
      ${line('Total', money(t.total, cur), 'big')}
      ${line('Deposit paid', money(priv?.deposit ?? 0, cur))}
      ${line('Balance due', money(t.balance, cur), 'due')}
    </table>
  </div>

  <div class="sign"><div>Client signature</div><div>For ${esc(brand)}</div></div>
  <div class="foot">${esc(brand)} · ${esc(order.branch?.name ?? '')}${order.branch?.phone ? ` · ${esc(order.branch.phone)}` : ''}${isRital ? ' · @rital.furniture' : ''}</div>
</body></html>`;
}

