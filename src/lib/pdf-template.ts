// The order sheet layout (pure HTML, no app code, so it can be previewed anywhere).
// Each branch has its own brand, so each gets its own sheet design:
//   Rital Aramoun  -> Rital Furniture (wine + grey, 3 circles logo)
//   Rital Damour   -> Maison du Rital (walnut + gold + beige, serif, MR monogram)
//   Zaatar Beirut  -> Gallery Zaatar  (red + black on white, geometric sans)
import { GALLERY_ZAATAR_LOGO_SVG, MAISON_DU_RITAL_LOGO } from './brand-assets';
import { money, shortDate, totals } from './format';
import type { Order, OrderPrivate } from './types';

export const RITAL_LOGO_SVG = `<svg viewBox="0 0 96 32" xmlns="http://www.w3.org/2000/svg"><circle cx="16" cy="16" r="15" fill="#8C1C21"/><g fill="#fff"><rect x="7" y="11" width="18" height="3" rx="1"/><rect x="9" y="14" width="2.2" height="9"/><rect x="20.8" y="14" width="2.2" height="9"/><rect x="9" y="18" width="14" height="1.6"/></g><circle cx="48" cy="16" r="15" fill="#7B7777"/><g fill="#fff"><rect x="41" y="8.5" width="14" height="9" rx="2"/><rect x="37.5" y="13.5" width="4.5" height="9" rx="1.5"/><rect x="54" y="13.5" width="4.5" height="9" rx="1.5"/><rect x="41" y="17" width="14" height="4.5" rx="1"/><rect x="39" y="22.5" width="1.6" height="2.5"/><rect x="55.4" y="22.5" width="1.6" height="2.5"/></g><circle cx="80" cy="16" r="15" fill="#8C1C21"/><g fill="none" stroke="#fff" stroke-width="1.6"><rect x="72.5" y="8" width="15" height="15" rx="1.2"/><path d="M72.5 13h15M72.5 18h15"/></g><g fill="#fff"><rect x="79" y="10" width="2" height="1.2" rx=".6"/><rect x="79" y="15" width="2" height="1.2" rx=".6"/><rect x="79" y="20" width="2" height="1.2" rx=".6"/><rect x="73.5" y="23" width="1.6" height="2.5"/><rect x="84.9" y="23" width="1.6" height="2.5"/></g></svg>`;

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]!);
// same, but Enter (new line) typed in the app stays a new line on the PDF
const escLines = (s: unknown) => esc(String(s ?? '').trim()).replace(/\r?\n/g, '<br>');
// a product detail ("Color", "Size"...). One line: next to its label. Several lines: under the label, one per row.
// Every line keeps its own direction, so Arabic + codes (اللون كله 5222/4) never get shuffled by the English label.
function field(label: string, value: unknown) {
  const lines = String(value ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  if (lines.length === 1) return `<div class="f"><span class="k">${label}</span> <bdi>${esc(lines[0])}</bdi></div>`;
  return `<div class="f"><span class="k">${label}</span>${lines.map((l) => `<div class="ln" dir="auto">${esc(l)}</div>`).join('')}</div>`;
}

// the client PDF never shows a delivery date; the factory PDF shows the 🏭 factory delivery date (when to bring it to our stock)
type HeadCtx = { no: string; date: string; branch: string; title: string };
type Theme = {
  brand: string;
  footer: string[]; // extra footer bits (handle, slogan)
  head: (c: HeadCtx) => string;
  css: string; // sets the colour variables + this brand's own touches
};

const docBlock = (c: HeadCtx) => `
  <div class="doc">
    <h1>${c.title}</h1>
    <div class="no">${esc(c.no)}</div>
    <div class="meta">Date: ${c.date}</div>
  </div>`;

export const THEMES: Record<string, Theme> = {
  // ---------------- Rital Aramoun ----------------
  'rital-aramoun': {
    brand: 'Rital Furniture',
    footer: ['@rital.furniture'],
    head: (c) => `
      <div class="top">
        <div>
          <div class="logo">${RITAL_LOGO_SVG}</div>
          <div class="brand">RITAL FURNITURE</div>
          <div class="tag">Everything your home deserves · ${esc(c.branch)}</div>
        </div>
        ${docBlock(c)}
      </div>`,
    css: `
      :root { --frame:#8C1C21; --ink:#231D1D; --muted:#6F6866; --accent:#8C1C21; --soft:#F6F2F1; --line:#ECE5E3; --th-bg:#8C1C21; --th-fg:#fff; --due-bg:#F8EDED; --due-fg:#8C1C21;
              --body: Inter, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; --display: var(--body); }
      .top { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:3px solid var(--accent); padding-bottom:12px; }
      .logo svg { width:120px; height:40px; display:block; }
      .brand { font-weight:800; letter-spacing:.14em; color:var(--accent); font-size:19.5px; margin-top:6px; }
      .tag { color:#7B7777; font-size:12px; margin-top:2px; }
      .doc h1 { text-transform:uppercase; letter-spacing:.08em; }`,
  },

  // ---------------- Rital Damour: Maison du Rital ----------------
  'rital-damour': {
    brand: 'Maison du Rital',
    footer: ['Furniture & Home Design'],
    head: (c) => `
      <div class="band">
        <img class="mr" src="${MAISON_DU_RITAL_LOGO}">
        <div class="doc">
          <div class="kicker">${esc(c.branch)}</div>
          <h1>${c.title}</h1>
          <div class="no">${esc(c.no)}</div>
          <div class="meta">${c.date}</div>
        </div>
      </div>
      <div class="orn"><span></span><i>◆</i><span></span></div>`,
    css: `
      :root { --frame:#B8894F; --ink:#3B1A06; --muted:#7A5B45; --accent:#6B3F1F; --gold:#B8894F; --soft:#F6EDE1; --line:#E8D9C4; --th-bg:transparent; --th-fg:#6B3F1F; --due-bg:#4A2610; --due-fg:#EBCB9A;
              --body: "Avenir Next", Avenir, Inter, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
              --display: "Cormorant Garamond", Didot, "Bodoni 72", "Playfair Display", Georgia, "Times New Roman", serif; }
      .band { display:flex; align-items:center; justify-content:space-between; background:linear-gradient(100deg,#D9C2A4 0%,#E6D3B9 45%,#EADBC5 100%); border-radius:10px; padding:10px 22px 10px 10px; }
      .mr { height:128px; border-radius:6px; display:block; }
      .band .doc .kicker { font-family:var(--body); text-transform:uppercase; letter-spacing:.28em; font-size:11px; color:var(--muted); }
      .band .doc h1 { font-family:var(--display); font-weight:600; font-size:39px; letter-spacing:.04em; color:var(--ink); margin:2px 0 0; }
      .band .doc .no { color:var(--accent); font-family:var(--display); font-size:22px; font-weight:700; letter-spacing:.06em; }
      .orn { display:flex; align-items:center; gap:10px; margin:12px 60px 2px; color:var(--gold); }
      .orn span { flex:1; height:1px; background:var(--gold); } .orn i { font-style:normal; font-size:11.5px; }
      .box { background:var(--soft); border-left:2px solid var(--gold); border-radius:0 6px 6px 0; }
      .box h3, .notes h3 { font-family:var(--body); letter-spacing:.24em; color:var(--gold); }
      .box b { font-family:var(--display); font-size:17px; }
      table.items th { border-top:1px solid var(--gold); border-bottom:1px solid var(--gold); letter-spacing:.2em; font-weight:600; }
      table.items td b { font-family:var(--display); font-size:16.5px; }
      .prow img { border-radius:3px; border:1px solid var(--line); }
      .k { color:var(--gold); }
      table.tot tr.big td { font-family:var(--display); font-size:19.5px; border-top:1px solid var(--gold); }
      table.tot tr.due td { font-family:var(--display); font-size:17px; letter-spacing:.02em; }
      .sign div { border-top-color:var(--gold); }
      .foot { color:var(--muted); letter-spacing:.14em; text-transform:uppercase; font-size:10px; border-top-color:var(--gold); }`,
  },

  // ---------------- Zaatar Beirut: Gallery Zaatar ----------------
  'zaatar-beirut': {
    brand: 'Gallery Zaatar',
    footer: ['Ain El Remmaneh, Beirut', 'Delivery to all Lebanon', '@zaatarfurniturelb'],
    head: (c) => `
      <div class="stripe"></div>
      <div class="top">
        <div class="zl">${GALLERY_ZAATAR_LOGO_SVG}</div>
        <div class="doc">
          <h1>${c.title.toUpperCase()}</h1>
          <div class="no">${esc(c.no)}</div>
          <div class="meta">Date: ${c.date}</div>
        </div>
      </div>`,
    css: `
      :root { --frame:#1F1F1F; --ink:#1F1F1F; --muted:#5C5C5C; --accent:#C1272D; --soft:#F4F4F4; --line:#E4E4E4; --th-bg:#1F1F1F; --th-fg:#fff; --due-bg:#C1272D; --due-fg:#fff;
              --body: "Century Gothic", "Avenir Next", Futura, Poppins, "TeX Gyre Adventor", -apple-system, Helvetica, Arial, sans-serif; --display: var(--body); }
      .stripe { height:7px; background:var(--accent); border-bottom:3px solid var(--ink); margin:-7mm -7mm 14px; border-radius:10px 10px 0 0; }
      .top { display:flex; justify-content:space-between; align-items:center; padding-bottom:12px; border-bottom:1px solid var(--line); }
      .zl svg { width:205px; height:auto; display:block; }
      .doc { background:var(--accent); color:#fff; padding:10px 16px 11px; border-radius:2px; min-width:150px; }
      .doc h1 { color:#fff; font-size:27.5px; letter-spacing:.18em; }
      .doc .no { color:#fff; font-size:18.5px; }
      .doc .meta { color:#FBE4E5; }
      .box { border-radius:0; border-top:3px solid var(--accent); }
      table.items th:first-child { border-left:4px solid var(--accent); }
      .prow img { border-radius:0; }
      table.tot tr.big td { border-top-color:var(--accent); }`,
  },
};

export const themeFor = (branchId: string) => THEMES[branchId] ?? THEMES['rital-aramoun'];

// Factory mode: only the chosen products, no prices / totals / client contact.
export type SheetOptions = { factory?: { name: string; nameAr?: string | null; itemIds: string[] } };

export function orderSheetHtml(
  order: Order,
  priv: OrderPrivate | null,
  photos: Record<string, string>,
  paidAfterDeposit = 0,
  opts: SheetOptions = {},
): string {
  const theme = themeFor(order.branch_id);
  const brand = order.branch?.brand || theme.brand;
  const fac = opts.factory;
  const items = fac ? (order.items ?? []).filter((i) => fac.itemIds.includes(i.id)) : (order.items ?? []);
  const cur = priv?.currency ?? 'USD';
  // one price for the whole order (no price per product)
  const t = totals(order.items ?? [], priv, priv?.discount ?? 0, priv?.delivery_fee ?? 0, priv?.deposit ?? 0);

  const rows = items
    .map((it, i) => {
      const pics = it.photos.map((ph) => photos[ph]).filter(Boolean); // every photo of the product
      const details = [
        field('Code', it.code),
        field('Color', it.color),
        field('Size', it.dimensions),
        field('Special', it.custom_notes),
      ]
        .filter(Boolean)
        .join('');
      // photos go in rows: a row never splits, but the rows can flow onto the next page
      // (before, the whole product jumped to page 2 and left page 1 nearly empty)
      const per = pics.length >= 3 ? 3 : 2;
      const picRows: string[] = [];
      for (let k = 0; k < pics.length; k += per) {
        picRows.push(`<div class="prow p${per}">${pics.slice(k, k + per).map((src) => `<img src="${src}">`).join('')}</div>`);
      }
      return `<tr class="irow">
        <td class="n">${i + 1}</td>
        <td class="it"><div class="keep"><b>${escLines(it.name)}</b>${details ? `<div class="det">${details}</div>` : ''}${
          picRows.length ? picRows[0] : ''
        }</div>${picRows.slice(1).join('')}</td>
        <td class="c">${it.qty}</td>
      </tr>`;
    })
    .join('');

  const line = (label: string, v: string, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${v}</td></tr>`;
  const foot = [brand, order.branch?.name, order.branch?.phone, ...theme.footer].filter(Boolean).map(esc).join(' · ');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  @page { size: A4; margin: 0; }
  html, body { margin: 0; padding: 0; }
  /* iPhone must not enlarge text on its own (it made lines wider than the page) */
  html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  /* printing / saving as PDF: the sheet is exactly A4 minus its margins, whatever the phone's screen */
  @media print { html, body { width: 210mm; } .sheet { width: calc(210mm - 18mm) !important; margin: 9mm !important; } }
  .sheet { box-sizing: border-box; margin: 9mm; min-height: calc(297mm - 18mm - 2px); border: 1.5px solid var(--frame); border-radius: 12px;
           padding: 7mm 7mm 6mm; display: flex; flex-direction: column; }
  .sheet-bottom { margin-top: auto; }
  * { box-sizing: border-box; }
  body { font-family: var(--body); color: var(--ink); font-size: 13px; margin: 0; }
  .doc { text-align: right; }
  .doc h1 { margin: 0; font-family: var(--display); font-size: 25.5px; color: var(--ink); }
  .doc .no { font-size: 17px; font-weight: 700; color: var(--accent); margin-top: 4px; }
  .doc .meta { color: var(--muted); margin-top: 4px; line-height: 1.5; }
  .boxes { display: flex; gap: 12px; margin: 14px 0; }
  .box { flex: 1; background: var(--soft); border-radius: 8px; padding: 10px 12px; }
  .box h3, .notes h3 { margin: 0 0 6px; font-size: 11.5px; letter-spacing: .12em; color: var(--accent); text-transform: uppercase; }
  .box div { line-height: 1.55; }
  table.items { width: 100%; border-collapse: collapse; border: 1px solid var(--line); }
  table.items th { background: var(--th-bg); color: var(--th-fg); font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; padding: 7px 6px; text-align: left; }
  table.items td { border-bottom: 1px solid var(--line); padding: 8px 6px; vertical-align: top; }
  table.items tr { page-break-inside: auto; break-inside: auto; }
  td.n { width: 22px; color: var(--muted); }
  /* 2 photos per row, sized from the column (not fixed pixels) so they never stack, whatever the paper or phone */
  .prow { display: grid; gap: 8px; margin-top: 8px; break-inside: avoid; page-break-inside: avoid; }
  .prow.p2 { grid-template-columns: repeat(2, minmax(0, 250px)); }
  .prow.p3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .prow img { width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 6px;
              background: var(--soft); display: block; break-inside: avoid; }
  .keep { break-inside: avoid; page-break-inside: avoid; display: block; }
  td.it { width: 100%; }
  td.it b { unicode-bidi: plaintext; text-align: left; }
  .det .f + .f { margin-top: 2px; } .det .ln { text-align: left; padding-left: 10px; }
  td.c { text-align: center; width: 40px; } table.items td.r, table.items th.r { text-align: right; white-space: nowrap; }
  table.items th:first-child, table.items td:first-child { padding-left: 10px; }
  table.items th:last-child, table.items td:last-child { padding-right: 12px; }
  .det { color: var(--muted); margin-top: 3px; line-height: 1.5; } .k { color: var(--accent); font-weight: 600; }
  .sum { display: flex; justify-content: space-between; gap: 18px; margin-top: 14px; page-break-inside: avoid; }
  .notes { flex: 1; color: var(--muted); line-height: 1.55; }
  table.tot { width: 250px; border-collapse: collapse; }
  table.tot td { padding: 4px 10px; } table.tot td:last-child { text-align: right; font-weight: 600; }
  table.tot tr.big td { border-top: 2px solid var(--ink); padding-top: 7px; font-size: 16px; font-weight: 800; }
  table.tot tr.due td { background: var(--due-bg); color: var(--due-fg); font-weight: 800; font-size: 15px; padding: 7px 10px; }
  .due-date { margin-top: 7px; padding: 5px 9px; border-radius: 6px; background: var(--due-bg); color: var(--due-fg); font-weight: 800; font-size: 14.5px; display: inline-block; }
  .sign { display: flex; gap: 40px; margin-top: 34px; page-break-inside: avoid; }
  .sign div { flex: 1; border-top: 1px solid var(--ink); padding-top: 5px; color: var(--muted); font-size: 12px; }
  .foot { margin-top: 22px; text-align: center; color: var(--muted); font-size: 11.5px; border-top: 1px solid var(--line); padding-top: 8px; }
  ${theme.css}
</style></head><body><div class="sheet">
  ${theme.head({
    no: order.order_no ?? 'Not synced yet',
    date: shortDate(new Date(order.created_at), 'en'),
    branch: order.branch?.name ?? '',
    title: fac ? 'Factory order' : 'Order',
  })}

  ${
    fac
      ? `<div class="boxes">
    <div class="box"><h3>Client</h3><div><b>${esc(order.client_name)}</b>${order.seller?.full_name ? `<br>Seller: ${esc(order.seller.full_name)}` : ''}<br>${items.length} product${items.length === 1 ? '' : 's'} to prepare</div></div>
    <div class="box"><h3>Factory</h3><div><b>${esc(fac.name)}</b>${fac.nameAr ? `<br><b dir="rtl">${esc(fac.nameAr)}</b>` : ''}<br>For ${esc(brand)} · ${esc(order.branch?.name ?? '')}${order.factory_date ? `<div class="due-date">Delivery date: ${shortDate(new Date(`${order.factory_date}T12:00:00`), 'en')}</div>` : ''}</div></div>
  </div>`
      : `<div class="boxes">
    <div class="box"><h3>Client</h3><div>
      <b>${esc(order.client_name)}</b>
      ${priv?.client_phone ? `<br>${esc(priv.client_phone)}` : ''}${priv?.client_phone2 ? ` · ${esc(priv.client_phone2)}` : ''}
      ${priv?.client_address ? `<br>${escLines(priv.client_address)}` : ''}
    </div></div>
    <div class="box"><h3>Order</h3><div>
      ${esc(order.title)}
      ${priv?.payment_method ? `<br>Payment: ${esc(priv.payment_method)}` : ''}
    </div></div>
  </div>`
  }

  <table class="items">
    <thead><tr><th>#</th><th>Item</th><th style="text-align:center">Qty</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="${fac ? 3 : 5}">No items</td></tr>`}</tbody>
  </table>

  ${
    fac
      ? `<div class="sum"><div class="notes">
      <h3>Instructions</h3>
      Please prepare the products above exactly as described (colors, sizes and special edits),
      then deliver them to our stock. Contact ${esc(order.branch?.name ?? brand)}${order.branch?.phone ? ` on ${esc(order.branch.phone)}` : ''} for any question.
    </div></div>`
      : `<div class="sum">
    <div class="notes">
      <h3>Terms</h3>
      Delivery dates depend on the factory. Custom sizes and colors are made to order.
      The balance is due on delivery.
    </div>
    <table class="tot">
      ${line('Total price', money(t.subtotal, cur))}
      ${priv?.discount ? line('Discount', '-' + money(priv.discount, cur)) : ''}
      ${priv?.delivery_fee ? line('Delivery', money(priv.delivery_fee, cur)) : ''}
      ${line('Total', money(t.total, cur), 'big')}
      ${line('Deposit paid', money(priv?.deposit ?? 0, cur))}
      ${paidAfterDeposit ? line('Later payments', money(paidAfterDeposit, cur)) : ''}
      ${t.balance - paidAfterDeposit <= 0.001 && t.total > 0
        ? line('Paid in full', '✓', 'due')
        : line('Balance due', money(t.balance - paidAfterDeposit, cur), 'due')}
    </table>
  </div>`
  }

  <div class="sheet-bottom">
    <div class="sign"><div>${fac ? `Received by ${esc(fac.name)}` : 'Client signature'}</div><div>For ${esc(brand)}</div></div>
    <div class="foot">${foot}</div>
  </div>
</div></body></html>`;
}
