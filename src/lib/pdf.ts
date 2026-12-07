// Branded order sheet PDF for the client (owner only: it includes prices).
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { photoUrls } from './photos';
import { orderSheetHtml, type SheetOptions } from './pdf-template';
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

export async function shareOrderPdf(order: Order, priv: OrderPrivate | null, payments: OrderPayment[] = [], opts: SheetOptions = {}) {
  const shown = opts.factory ? (order.items ?? []).filter((i) => opts.factory!.itemIds.includes(i.id)) : (order.items ?? []);
  const paths = shown.map((i) => i.photos[0]).filter((p): p is string => !!p);
  const photos = await inlinePhotos(paths);
  const html = orderSheetHtml(order, priv, photos, payments.reduce((s, p) => s + p.amount, 0), opts);

  if (Platform.OS === 'web') {
    // desktop browser: open the sheet and let "Save as PDF" do the rest
    const w = window.open('', '_blank');
    if (!w) throw new Error('Allow pop-ups to make the PDF');
    w.document.write(html);
    w.document.close();
    setTimeout(() => w.print(), 400);
    return;
  }
  const { uri: tmp } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  // give the file a real name so WhatsApp shows "RA-0001 Mona Haddad.pdf"
  let uri = tmp;
  try {
    const safe = `${order.order_no ?? 'Order'} ${opts.factory ? opts.factory.name : order.client_name}`.replace(/[^\w\- ]+/g, '').trim() || 'Order';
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
