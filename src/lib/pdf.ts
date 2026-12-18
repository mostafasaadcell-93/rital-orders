// Branded order sheet PDF for the client (owner only: it includes prices).
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { photoUrls } from './photos';
import { orderSheetHtml, type SheetOptions } from './pdf-template';
import { t } from './i18n';
import type { Order, OrderPayment, OrderPrivate } from './types';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let out = '';
  let i = 0;
  for (; i + 2 < b.length; i += 3) {
    const n = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  if (i < b.length) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + '=';
  }
  return out;
}

// iOS can't load remote/local images while printing, so photos go inside the HTML as base64.
async function inlinePhotos(paths: string[]): Promise<Record<string, string>> {
  const urls = await photoUrls(paths);
  const out: Record<string, string> = {};
  await Promise.all(
    paths.map(async (p) => {
      const u = urls[p];
      if (!u) return;
      try {
        const res = await fetch(u);
        out[p] = `data:image/jpeg;base64,${toBase64(await res.arrayBuffer())}`;
      } catch {
        // offline: the sheet is still made, without that photo
      }
    }),
  );
  return out;
}

// Named after the client: "RD-0002 Abed kassem". Factory PDF adds the factory: "RD-0002 Abed kassem (Mhmd Assaf)"
function pdfName(order: Order, opts: SheetOptions): string {
  const who = order.client_name.split('\n')[0].trim();
  const factory = opts.factory ? (opts.factory.name || opts.factory.nameAr || '').trim() : '';
  return `${order.order_no ?? 'Order'} ${who}${factory ? ` (${factory})` : ''}`
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Web app only: a top bar to go back to the app (the PDF page has no browser buttons on the
// iPhone home-screen app) + print again. Phones (Android + iPhone/iPad) also get "📤 WhatsApp": the PDF file is made
// right on the phone and handed to the share sheet (no saving / printing first).
// Hidden on the printed page.
// phones (Android, iPhone, iPad, which says "Macintosh" but has a touch screen)
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// phones: the PDF maker (html2pdf, in /public/vendor) goes INSIDE the PDF page, so the page needs no network
let pdfLib: Promise<string | null> | null = null;
function androidPdfLib(): Promise<string | null> {
  if (Platform.OS !== 'web' || !isPhone()) return Promise.resolve(null);
  pdfLib ??= fetch('/vendor/html2pdf.bundle.min.js')
    .then((r) => (r.ok ? r.text() : null))
    .then((js) => (js ? js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--') : null))
    .catch(() => {
      pdfLib = null; // try again next time
      return null;
    });
  return pdfLib;
}

function webBar(appUrl: string, fileName: string, inlineLib: string | null) {
  const back = t('← Back');
  const print = t('🖨️ Print / Save PDF');
  const L = {
    share: t('📤 WhatsApp'),
    preparing: t('⏳ Preparing...'),
    ready: t('📤 WhatsApp'),
    failed: t('Could not make the PDF. Use Print / Save PDF instead.'),
  };
  const lib = `${new URL(appUrl).origin}/vendor/html2pdf.bundle.min.js`;
  return `${inlineLib ? `<script>${inlineLib}</script>` : ''}<div class="webbar">
  <button onclick="goBack()">${back}</button>
  <span class="right">
    <button class="w" id="wa" style="display:none" onclick="sharePdf()">${L.share}</button>
    <button class="p" onclick="window.print()">${print}</button>
  </span>
</div>
<style>
  .webbar { position: sticky; top: 0; z-index: 9; display: flex; gap: 10px; justify-content: space-between; padding: 10px 12px;
            background: #fff; border-bottom: 1px solid #eee; }
  .webbar .right { display: flex; gap: 10px; }
  .webbar button { font: 700 16px -apple-system, system-ui, 'Segoe UI', sans-serif; padding: 10px 18px; border-radius: 999px;
                   border: 1.5px solid #8C1C21; background: #fff; color: #8C1C21; cursor: pointer; }
  .webbar button.p { background: #8C1C21; color: #fff; }
  .webbar button.w { background: #1FA855; border-color: #1FA855; color: #fff; }
  .webbar button.w.busy { opacity: .6; }
  .phone .webbar { padding: 18px 22px; }
  .phone .webbar button { font-size: 28px; padding: 16px 24px; border-width: 3px; }
  .webbar button { white-space: nowrap; }
  .phone .webbar .right { gap: 12px; }
  .pdfgen .sheet { min-height: calc(297mm - 18mm - 10px) !important; } /* one page, never a blank 2nd one */
  @media print { .webbar { display: none !important; } }
</style>
<script>
  // phones: show the full A4 page (zoomed out, pinch to zoom) instead of squeezing it into the phone's width
  if (screen.width < 700) {
    var vp = document.querySelector('meta[name=viewport]');
    if (vp) vp.setAttribute('content', 'width=794'); // exactly one A4 page wide: printing / saving never cuts the right side
    document.documentElement.classList.add('phone');
  }
  function goBack() {
    try { window.close(); } catch (e) {}
    // still here (the browser kept the page open): go back, or straight to the app
    setTimeout(function () { if (history.length > 1) history.back(); else location.href = ${JSON.stringify(appUrl)}; }, 300);
  }

  // ---- 📤 WhatsApp (Android + iPhone) ----
  var NAME = ${JSON.stringify(fileName)}, L = ${JSON.stringify(L)}, LIB = ${JSON.stringify(lib)};
  var pdfFile = null, making = null;
  function canShareFiles() {
    try {
      return (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) && !!navigator.share && !!navigator.canShare &&
        navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] });
    } catch (e) { return false; }
  }
  function waBtn(label, busy) { var b = document.getElementById('wa'); b.textContent = label; b.classList.toggle('busy', !!busy); }
  function loadLib() {
    return new Promise(function (ok, bad) {
      if (window.html2pdf) return ok();
      var s = document.createElement('script'); s.src = LIB; s.onload = ok; s.onerror = bad; document.head.appendChild(s);
    });
  }
  function makePdf() {
    if (making) return making;
    making = loadLib().then(function () {
      document.documentElement.classList.add('pdfgen');
      var el = document.querySelector('.sheet');
      // iPhone draws nothing on a canvas over ~16M pixels: long orders get a slightly lower sharpness
      var scale = Math.max(1, Math.min(2, Math.sqrt(12e6 / Math.max(1, el.offsetWidth * el.scrollHeight))));
      return window.html2pdf().set({
        margin: 0,
        filename: NAME + '.pdf',
        image: { type: 'jpeg', quality: 0.92 },
        html2canvas: { scale: scale, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true },
        pagebreak: { mode: ['css'], avoid: ['.keep', '.prow', 'tr:not(.irow)'] }
      }).from(el).outputPdf('blob');
    }).then(function (blob) {
      document.documentElement.classList.remove('pdfgen');
      pdfFile = new File([blob], NAME + '.pdf', { type: 'application/pdf' });
      waBtn(L.ready);
      return pdfFile;
    }, function (e) {
      document.documentElement.classList.remove('pdfgen');
      making = null; waBtn(L.share);
      throw e;
    });
    return making;
  }
  function sharePdf() {
    if (!pdfFile) { // not ready yet: finish it, then one more tap sends it (phones want a fresh tap to share)
      waBtn(L.preparing, true);
      makePdf().catch(function () { alert(L.failed); });
      return;
    }
    // the file ONLY: WhatsApp on iPhone fails ("Couldn't send message") when a title or text comes with it
    navigator.share({ files: [pdfFile] }).catch(function (e) {
      if (e && e.name === 'AbortError') return; // closed the share sheet
      var a = document.createElement('a'); // sharing refused: download the PDF instead
      a.href = URL.createObjectURL(pdfFile); a.download = NAME + '.pdf'; document.body.appendChild(a); a.click(); a.remove();
    });
  }
  if (canShareFiles()) {
    document.getElementById('wa').style.display = '';
    waBtn(L.preparing, true);
    setTimeout(function () { makePdf().catch(function () {}); }, 700); // ready before the tap
  }
</script>`;
}

export async function shareOrderPdf(order: Order, priv: OrderPrivate | null, payments: OrderPayment[] = [], opts: SheetOptions = {}) {
  const shown = opts.factory ? (order.items ?? []).filter((i) => opts.factory!.itemIds.includes(i.id)) : (order.items ?? []);
  const paths = shown.flatMap((i) => i.photos);
  const [photos, lib] = await Promise.all([inlinePhotos(paths), androidPdfLib()]);
  const html = orderSheetHtml(order, priv, photos, payments.reduce((s, p) => s + p.amount, 0), opts);

  if (Platform.OS === 'web') {
    // desktop browser: open the sheet and let "Save as PDF" do the rest
    const w = window.open('', '_blank');
    if (!w) throw new Error(t('Allow pop-ups to make the PDF'));
    // Safari / Chrome name the saved PDF after the page title: "RD-0002 Abed kassem"
    const name = pdfName(order, opts);
    const titled = html.replace('<head>', `<head><title>${name.replace(/[<>&"]/g, '')}</title>`);
    w.document.write(titled.replace('<body>', () => '<body>' + webBar(window.location.href, name, lib))); // a function: the library is full of $ signs
    w.document.close();
    w.document.title = name;
    // phones: no print dialog on top (it would hide the 📤 WhatsApp button); computers: print right away
    if (!lib) setTimeout(() => w.print(), 400);
    return;
  }
  const { uri: tmp } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  // give the file a real name so WhatsApp shows "RA-0001 Mona Haddad.pdf"
  let uri = tmp;
  try {
    const safe = pdfName(order, opts).trim() || 'Order'; // pdfName already removed the characters a file name can't have
    const named = new File(Paths.cache, `${safe}.pdf`);
    if (named.exists) named.delete();
    await new File(tmp).copy(named);
    uri = named.uri;
  } catch {
    // keep the temporary name
  }
  await Sharing.shareAsync(uri, {
    UTI: '.pdf',
    mimeType: 'application/pdf',
    dialogTitle: pdfName(order, opts),
  });
}
