// Supabase Edge Function 'push': sends lock-screen notifications (0034).
// Called only by the database (push_send) with the shared x-push-secret. "Verify JWT" must stay OFF.
// The keys come from Supabase Vault through push_config() (service role only), not from function secrets.
// The database picks WHO; here we write the text in each phone's language and send it:
//   • Android app → Expo push service (Firebase behind it)
//   • iPhone home-screen app & browsers → Web Push (VAPID)
// Phones that are gone (uninstalled, turned off) are removed.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

type Lang = 'en' | 'ar';
type Row = { id: string; user_id: string; kind: 'expo' | 'web'; token: string; keys: { p256dh: string; auth: string } | null; lang: Lang };
type Data = Record<string, unknown>;

function secretKey(): string {
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (raw) {
    try {
      const keys = JSON.parse(raw) as Record<string, string>;
      const k = keys['default'] ?? Object.values(keys)[0];
      if (k) return k;
    } catch {
      // fall through
    }
  }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!legacy) throw new Error('No secret key available to the function');
  return legacy;
}

const s = (v: unknown) => (v == null ? '' : String(v));

// ---------- the words ----------
function text(kind: string, d: Data, by: string, lang: Lang): { title: string; body: string } {
  const ar = lang === 'ar';
  const price = d.access === 'price';
  switch (kind) {
    case 'new_order':
      return {
        title: ar ? `🆕 طلبية جديدة ${s(d.order_no)}` : `🆕 New order ${s(d.order_no)}`,
        body: [s(d.client), s(d.branch), by ? (ar ? `بواسطة ${by}` : `by ${by}`) : ''].filter(Boolean).join(' · '),
      };
    case 'access_request':
      if (d.access === 'branch')
        return {
          title: ar ? '🔀 طلب نقل طلبية' : '🔀 Move order request',
          body: ar ? `${s(d.who)} يطلب نقل ${s(d.order_no)} من ${s(d.from)} إلى ${s(d.to)}` : `${s(d.who)} asks to move ${s(d.order_no)} from ${s(d.from)} to ${s(d.to)}`,
        };
      return {
        title: price ? (ar ? '💰 طلب إذن لتعديل السعر' : '💰 Price permission request') : ar ? '✏️ طلب إذن لتعديل الطلبية' : '✏️ Order permission request',
        body: ar ? `${s(d.who)} يطلب تعديل ${s(d.order_no)}` : `${s(d.who)} asks to edit ${s(d.order_no)}`,
      };
    case 'access_answer':
      if (d.access === 'branch')
        return d.granted
          ? { title: ar ? '🔀 نُقلت الطلبية' : '🔀 Order moved', body: ar ? `صارت في ${s(d.to)}` : `Now in ${s(d.to)}` }
          : { title: ar ? '❌ رُفض النقل' : '❌ Move refused', body: ar ? `${s(d.order_no)} تبقى في ${s(d.from)}` : `${s(d.order_no)} stays in ${s(d.from)}` };
      return d.granted
        ? { title: ar ? '✅ تمت الموافقة على الإذن' : '✅ Permission granted', body: `${s(d.order_no)} · ${price ? (ar ? 'السعر' : 'price') : ar ? 'الطلبية' : 'order'}` }
        : { title: ar ? '❌ رُفض الإذن' : '❌ Permission refused', body: `${s(d.order_no)} · ${price ? (ar ? 'السعر' : 'price') : ar ? 'الطلبية' : 'order'}` };
    case 'in_stock':
      return {
        title: ar ? `📦 ${s(d.order_no)} صارت في المخزن` : `📦 ${s(d.order_no)} is in stock`,
        body: ar ? `${s(d.client)} · كل المنتجات وصلت` : `${s(d.client)} · all products received`,
      };
    case 'delivered':
      return { title: ar ? `✅ ${s(d.order_no)} تم التسليم` : `✅ ${s(d.order_no)} delivered`, body: s(d.client) };
    case 'arrival':
      return {
        title: ar ? `📥 وارد جديد ${s(d.arrival_no)}` : `📥 New arrival ${s(d.arrival_no)}`,
        body: [d.factory ? (ar ? `من ${s(d.factory)}` : `From ${s(d.factory)}`) : '', by ? (ar ? `بواسطة ${by}` : `by ${by}`) : ''].filter(Boolean).join(' · '),
      };
    case 'stock_showroom':
      return {
        title: ar ? `➡️ بضاعة لصالة ${s(d.branch)}` : `➡️ Stock sent to ${s(d.branch)}`,
        body: `${s(d.qty)} × ${s(d.item)}`,
      };
    case 'stock_client':
      return {
        title: ar ? `➡️ بضاعة لطلبية ${s(d.order_no)}` : `➡️ Stock sent to ${s(d.order_no)}`,
        body: `${s(d.qty)} × ${s(d.item)} · ${s(d.client)}`,
      };
    default:
      return { title: 'Furniture Orders', body: '' };
  }
}

// ---------- where a tap opens (each role has its own screens) ----------
function link(kind: string, d: Data, role: string): string {
  if (d.order_id) {
    const id = s(d.order_id);
    if (role === 'worker') return `/job/${id}`;
    if (role === 'accountant') return `/stock-order/${id}`;
    if (role === 'delivery') return `/dispatch/${id}`;
    if (kind === 'access_request') return `/activity`;
    if (kind === 'access_answer' && d.access === 'branch' && d.granted) return '/orders';
    return `/order/${id}`;
  }
  if (d.arrival_id) {
    const id = s(d.arrival_id);
    if (role === 'worker') return `/arrivals/${id}`;
    if (role === 'accountant') return `/wh/${id}`;
    return `/warehouse/${id}`;
  }
  if (kind === 'stock_showroom') return role === 'worker' ? '/arrivals' : '/warehouse';
  return '/';
}

type Config = { push_secret: string | null; vapid_public: string | null; vapid_private: string | null };
let config: Config | null = null;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('no', { status: 405 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false } });
  if (!config) {
    const { data: cfg, error } = await db.rpc('push_config');
    if (error) return new Response('config', { status: 500 });
    config = cfg as Config;
  }
  if (!config.push_secret || req.headers.get('x-push-secret') !== config.push_secret) return new Response('no', { status: 401 });

  const { users, kind, data, by } = (await req.json()) as { users: string[]; kind: string; data: Data; by?: string | null };
  if (!Array.isArray(users) || !users.length) return Response.json({ sent: 0 });

  const [{ data: rows }, { data: people }] = await Promise.all([
    db.from('push_tokens').select('id, user_id, kind, token, keys, lang').in('user_id', users),
    db.from('profiles').select('id, role').in('id', users),
  ]);
  const roleOf = new Map((people ?? []).map((p) => [p.id as string, String(p.role)]));
  const tokens = (rows ?? []) as Row[];
  const dead: string[] = [];
  let sent = 0;

  // ---- Android (Expo) ----
  const expo = tokens.filter((t) => t.kind === 'expo');
  if (expo.length) {
    const messages = expo.map((t) => {
      const w = text(kind, data, s(by), t.lang);
      return { to: t.token, title: w.title, body: w.body, sound: 'default', priority: 'high', channelId: 'default',
               data: { url: link(kind, data, roleOf.get(t.user_id) ?? '') } };
    });
    for (let i = 0; i < messages.length; i += 100) {
      const part = messages.slice(i, i + 100);
      try {
        const r = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(part),
        });
        const j = (await r.json()) as { data?: { status: string; details?: { error?: string } }[] };
        (j.data ?? []).forEach((tk, k) => {
          if (tk.status === 'ok') sent++;
          else if (tk.details?.error === 'DeviceNotRegistered') dead.push(expo[i + k].id);
          else console.warn('expo push', tk);
        });
      } catch (e) {
        console.error('expo push failed', e);
      }
    }
  }

  // ---- iPhone home-screen app & browsers (Web Push) ----
  const web = tokens.filter((t) => t.kind === 'web' && t.keys?.p256dh && t.keys?.auth);
  if (web.length && config.vapid_public && config.vapid_private) {
    webpush.setVapidDetails('https://rital-orders.vercel.app', config.vapid_public, config.vapid_private);
    await Promise.all(
      web.map(async (t) => {
        const w = text(kind, data, s(by), t.lang);
        const payload = JSON.stringify({ title: w.title, body: w.body, url: link(kind, data, roleOf.get(t.user_id) ?? ''), tag: `${kind}-${s(data.order_id ?? data.arrival_id ?? '')}` });
        try {
          await webpush.sendNotification({ endpoint: t.token, keys: t.keys! }, payload, { TTL: 60 * 60 * 24, urgency: 'high' });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) dead.push(t.id);
          else console.warn('web push', code, (e as Error).message);
        }
      }),
    );
  }

  if (dead.length) await db.from('push_tokens').delete().in('id', dead);
  return Response.json({ sent, removed: dead.length });
});
