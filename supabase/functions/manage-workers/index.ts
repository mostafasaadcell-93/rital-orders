// Supabase Edge Function: the owner creates / edits / disables WORKER and EMPLOYEE accounts.
// Workers, employees and the accountant all log in with a username + 6-digit PIN. Employees are locked to one branch (branch_id). Behind the scenes each worker is a
// Supabase user with the email "<username>@workers.ritalorders.app" (never emailed).
import { createClient } from 'jsr:@supabase/supabase-js@2';

// accounts the owner manages (the owner account itself is never touched here)
const TEAM_ROLES = ['worker', 'employee', 'accountant', 'supervisor', 'delivery'];

const WORKER_DOMAIN = 'workers.ritalorders.app';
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

const cleanUsername =(u: unknown) => String(u ?? '').trim().toLowerCase();
const usernameOk = (u: string) => /^[a-z0-9][a-z0-9._-]{2,23}$/.test(u);
const pinOk = (p: unknown) => /^\d{6}$/.test(String(p ?? ''));
const nameOk = (n: unknown) => String(n ?? '').trim().length >= 2;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1) who is calling? must be an active owner
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData.user) return reply(401, { error: 'Not logged in' });
  const { data: me } = await admin.from('profiles').select('role, active').eq('id', userData.user.id).single();
  if (!me || (me.role !== 'owner' && me.role !== 'supervisor') || !me.active) return reply(403, { error: 'Owner only' });
  // supervisors manage the team like the owner, but only the owner manages supervisors
  const isRealOwner = me.role === 'owner';
  const ownerOnly = () => reply(403, { error: 'Only the owner can manage supervisors' });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(400, { error: 'Bad JSON' }); }

  const role = body.role === 'employee' ? 'employee' : body.role === 'accountant' ? 'accountant' : body.role === 'supervisor' ? 'supervisor' : body.role === 'delivery' ? 'delivery' : 'worker';
  async function branchOk(b: unknown) {
    if (typeof b !== 'string' || !b) return false;
    const { data } = await admin.from('branches').select('id').eq('id', b).maybeSingle();
    return !!data;
  }

  // 2) create a worker or an employee
  if (body.action === 'create') {
    if (role === 'supervisor' && !isRealOwner) return ownerOnly();
    const username = cleanUsername(body.username);
    if (role === 'employee' && !(await branchOk(body.branch_id))) return reply(400, { error: 'Choose the branch for this employee' });
    const fullName = String(body.full_name ?? '').trim();
    if (!nameOk(fullName)) return reply(400, { error: 'Enter the full name' });
    if (!usernameOk(username)) return reply(400, { error: 'Username: 3-24 letters or numbers, no spaces' });
    if (!pinOk(body.pin)) return reply(400, { error: 'PIN must be exactly 6 digits' });

    const { data: taken } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
    if (taken) return reply(409, { error: 'That username is already used' });

    const { data: created, error } = await admin.auth.admin.createUser({
      email: `${username}@${WORKER_DOMAIN}`,
      password: String(body.pin),
      email_confirm: true,
      user_metadata: { full_name: fullName, username, role },
    });
    if (error || !created.user) return reply(400, { error: error?.message ?? 'Could not create user' });

    const { error: pErr } = await admin.from('profiles').insert({
      id: created.user.id, full_name: fullName, username, role, active: true,
      branch_id: role === 'employee' ? body.branch_id : null,
    });
    if (pErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return reply(400, { error: pErr.message });
    }
    return reply(200, { ok: true, id: created.user.id });
  }

  // 3) update a worker / employee: name, PIN, active on/off, employee's branch
  if (body.action === 'update') {
    const id = String(body.id ?? '');
    const { data: target } = await admin.from('profiles').select('id, role').eq('id', id).maybeSingle();
    if (!target || !TEAM_ROLES.includes(target.role)) return reply(404, { error: 'Account not found' });
    if (target.role === 'supervisor' && !isRealOwner) return ownerOnly();

    const patch: Record<string, unknown> = {};
    if (body.full_name !== undefined) {
      if (!nameOk(body.full_name)) return reply(400, { error: 'Enter the full name' });
      patch.full_name = String(body.full_name).trim();
    }
    if (body.active !== undefined) patch.active = !!body.active;
    if (body.branch_id !== undefined) {
      if (target.role !== 'employee') return reply(400, { error: 'Only employees have a branch' });
      if (!(await branchOk(body.branch_id))) return reply(400, { error: 'Unknown branch' });
      patch.branch_id = body.branch_id;
    }
    if (Object.keys(patch).length) {
      const { error } = await admin.from('profiles').update(patch).eq('id', id);
      if (error) return reply(400, { error: error.message });
    }

    const authPatch: Record<string, unknown> = {};
    if (body.pin !== undefined) {
      if (!pinOk(body.pin)) return reply(400, { error: 'PIN must be exactly 6 digits' });
      authPatch.password = String(body.pin);
    }
    // a disabled worker is also signed out everywhere and can't log back in
    if (body.active !== undefined) authPatch.ban_duration = body.active ? 'none' : '876000h';
    if (Object.keys(authPatch).length) {
      const { error } = await admin.auth.admin.updateUserById(id, authPatch);
      if (error) return reply(400, { error: error.message });
    }
    return reply(200, { ok: true });
  }

  // 4) remove for good: the login is destroyed, the name stays on every old order
  if (body.action === 'remove') {
    const id = String(body.id ?? '');
    const { data: target } = await admin.from('profiles').select('id, role, removed_at').eq('id', id).maybeSingle();
    if (!target || !TEAM_ROLES.includes(target.role)) return reply(404, { error: 'Account not found' });
    if (target.role === 'supervisor' && !isRealOwner) return ownerOnly();
    if (target.removed_at) return reply(200, { ok: true });

    // locked forever + a random password + the username freed (the old email is renamed)
    const { error: authErr } = await admin.auth.admin.updateUserById(id, {
      email: `removed-${id}@workers.ritalorders.app`,
      password: crypto.randomUUID() + crypto.randomUUID(),
      ban_duration: '876000h',
    });
    if (authErr) return reply(400, { error: authErr.message });
    const { error } = await admin
      .from('profiles')
      .update({ active: false, removed_at: new Date().toISOString(), username: null })
      .eq('id', id);
    if (error) return reply(400, { error: error.message });
    return reply(200, { ok: true });
  }

  return reply(400, { error: 'Unknown action' });
});
