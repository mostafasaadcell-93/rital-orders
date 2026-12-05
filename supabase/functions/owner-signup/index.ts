// Supabase Edge Function: a new OWNER creates their account from the login screen.
// Protected by the owner invite code (set by an existing owner in "My account")
// and a maximum number of owners (app_settings.max_owners, default 3).
// Deploy with "Verify JWT" OFF: the caller is not logged in yet.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// New projects: SUPABASE_SECRET_KEYS = {"default": "sb_secret_..."}. Older projects: SUPABASE_SERVICE_ROLE_KEY.
function secretKey(): string {
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (raw) {
    try {
      const keys = JSON.parse(raw) as Record<string, string>;
      const k = keys['default'] ?? Object.values(keys)[0];
      if (k) return k;
    } catch {
      // fall through to the legacy key
    }
  }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!legacy) throw new Error('No secret key available to the function');
  return legacy;
}

// compare without leaking how many characters matched
function sameCode(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Bad request' });
  }
  const fullName = String(body.full_name ?? '').trim();
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const code = String(body.code ?? '').trim().toUpperCase();

  if (fullName.length < 2) return reply(400, { error: 'Enter your full name' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: 'Enter a valid email' });
  if (password.length < 8) return reply(400, { error: 'Password must be at least 8 characters' });
  if (!code) return reply(400, { error: 'Enter the owner invite code' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1) the code
  const { data: settings } = await admin.from('app_settings').select('key, value').in('key', ['owner_code', 'max_owners']);
  const get = (k: string) => settings?.find((s) => s.key === k)?.value;
  const realCode = (get('owner_code') ?? '').toUpperCase();
  if (!realCode) return reply(403, { error: 'Owner sign-up is closed. Ask the owner to create an invite code.' });
  if (!sameCode(code, realCode)) {
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    return reply(403, { error: 'Wrong invite code' });
  }

  // 2) the limit
  const max = Math.max(1, parseInt(get('max_owners') ?? '3', 10) || 3);
  const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner').eq('active', true);
  if ((count ?? 0) >= max) return reply(403, { error: `There are already ${max} owners. Ask an owner to free a place.` });

  // 3) create the login (no confirmation email needed) + the owner profile
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !created.user) {
    const msg = /already|registered|exists/i.test(error?.message ?? '') ? 'This email already has an account. Log in instead.' : (error?.message ?? 'Could not create the account');
    return reply(400, { error: msg });
  }
  const { error: pErr } = await admin.from('profiles').insert({ id: created.user.id, full_name: fullName, role: 'owner', active: true });
  if (pErr) {
    await admin.auth.admin.deleteUser(created.user.id);
    return reply(400, { error: pErr.message });
  }
  return reply(200, { ok: true });
});
