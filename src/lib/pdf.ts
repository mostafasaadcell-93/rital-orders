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

// "RD-0002 Abed kassem" (client PDF) or "RD-0002 Ali Jaber" (factory PDF)
function pdfName(order: Order, opts: SheetOptions): string {
  const who = (opts.factory ? opts.factory.name : order.client_name).split('\n')[0].trim();
  return `${order.order_no ?? 'Order'} ${who}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Web app only: a top bar to go back to the app (the PDF page has no browser buttons on the
// iPhone home-screen app) + print again. Hidden on the printed page.
function webBar(appUrl: string) {
  const back = t('← Back');
  const print = t('🖨️ Print / Save PDF');
  return `<div class="webbar">
  <button onclick="goBack()">${back}</button>
  <button class="p" onclick="window.print()">${print}</button>
</div>
<style>
  .webbar { position: sticky; top: 0; z-index: 9; display: flex; gap: 10px; justify-content: space-between; padding: 10px 12px;
            background: #fff; border-bottom: 1px solid #eee; }
  .webbar button { font: 700 16px -apple-system, system-ui, 'Segoe UI', sans-serif; padding: 10px 18px; border-radius: 999px;
                   border: 1.5px solid #8C1C21; background: #fff; color: #8C1C21; cursor: pointer; }
  .webbar button.p { background: #8C1C21; color: #fff; }
  .phone .webbar { padding: 18px 22px; }
  .phone .webbar button { font-size: 32px; padding: 18px 32px; border-width: 3px; }
  @media print { .webbar { display: none !important; } }
</style>
<script>
  // phones: show the full A4 page (zoomed out, pinch to zoom) instead of squeezing it into the phone's width
  if (screen.width < 700) {
    var vp = document.querySelector('meta[name=viewport]');
    if (vp) vp.setAttribute('content', 'width=820');
    document.documentElement.classList.add('phone');
  }
  function goBack() {
    try { window.close(); } catch (e) {}
    // still here (the browser kept the page open): go back, or straight to the app
    setTimeout(function () { if (history.length > 1) history.back(); else location.href = ${JSON.stringify(appUrl)}; }, 300);
  }
</script>`;
}

export async function shareOrderPdf(order: Order, priv: OrderPrivate | null, payments: OrderPayment[] = [], opts: SheetOptions = {}) {
  const shown = opts.factory ? (order.items ?? []).filter((i) => opts.factory!.itemIds.includes(i.id)) : (order.items ?? []);
  const paths = shown.flatMap((i) => i.photos);
  const photos = await inlinePhotos(paths);
  const html = orderSheetHtml(order, priv, photos, payments.reduce((s, p) => s + p.amount, 0), opts);

  if (Platform.OS === 'web') {
    // desktop browser: open the sheet and let "Save as PDF" do the rest
    const w = window.open('', '_blank');
    if (!w) throw new Error(t('Allow pop-ups to make the PDF'));
    // Safari / Chrome name the saved PDF after the page title: "RD-0002 Abed kassem" or "RD-0002 Ali Jaber"
    const name = pdfName(order, opts);
    const titled = html.replace('<head>', `<head><title>${name.replace(/[<>&"]/g, '')}</title>`);
    w.document.write(titled.replace('<body>', '<body>' + webBar(window.location.href)));
    w.document.close();
    w.document.title = name;
    setTimeout(() => w.print(), 400);
    return;
  }
  const { uri: tmp } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  // give the file a real name so WhatsApp shows "RA-0001 Mona Haddad.pdf"
  let uri = tmp;
  try {
    const safe = pdfName(order, opts).replace(/[^\w\- ]+/g, '').trim() || 'Order';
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
    dialogTitle: `${order.order_no ?? 'Order'} - ${opts.factory ? opts.factory.name : order.client_name}`,
  });
}
