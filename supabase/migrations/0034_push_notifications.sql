-- =====================================================================
-- 0034: 🔔 Lock-screen notifications
--   * push_tokens: each phone / home-screen web app that turned notifications on
--     (Android app = Expo push token, iPhone & browsers = Web Push subscription).
--   * The database decides WHO gets an alert, then hands it to the 'push' edge function,
--     which writes the text (English / Arabic, per phone) and sends it.
--   * Alerts: permission requests + answers, new orders, in stock / delivered,
--     warehouse arrivals and send-outs. The person who did the action never gets it.
--   * A failed alert never blocks the real action (all wrapped).
-- Keys live in Supabase Vault: 'push_secret' (database ↔ sender), 'vapid_public_key', 'vapid_private_key'.
-- Only the 'push' edge function (service role) can read them, through push_config().
-- Safe to re-run.
-- =====================================================================

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create table if not exists public.push_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('expo', 'web')),
  token       text not null unique,          -- Expo token, or the Web Push endpoint
  keys        jsonb,                          -- Web Push: { p256dh, auth }
  lang        text not null default 'en' check (lang in ('en', 'ar')),
  platform    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
drop policy if exists "own push tokens" on public.push_tokens;
create policy "own push tokens" on public.push_tokens for select using (user_id = auth.uid());

-- the app saves / refreshes this phone (a phone that changes user moves to the new user)
create or replace function public.save_push_token(p_kind text, p_token text, p_keys jsonb default null,
                                                  p_lang text default 'en', p_platform text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'NOT_ALLOWED'; end if;
  if p_kind not in ('expo', 'web') or coalesce(trim(p_token), '') = '' then raise exception 'BAD_TOKEN'; end if;
  insert into push_tokens (user_id, kind, token, keys, lang, platform)
  values (auth.uid(), p_kind, p_token, p_keys, case when p_lang = 'ar' then 'ar' else 'en' end, p_platform)
  on conflict (token) do update
    set user_id = auth.uid(), kind = excluded.kind, keys = excluded.keys, lang = excluded.lang,
        platform = excluded.platform, updated_at = now();
end $$;

-- log out / turn off on this phone
create or replace function public.remove_push_token(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from push_tokens where token = p_token and user_id = auth.uid();
end $$;

revoke execute on function public.save_push_token(text, text, jsonb, text, text) from public, anon;
grant execute on function public.save_push_token(text, text, jsonb, text, text) to authenticated;
revoke execute on function public.remove_push_token(text) from public, anon;
grant execute on function public.remove_push_token(text) to authenticated;

-- the sender's keys (service role only)
create or replace function public.push_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'push_secret',  (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret' limit 1),
    'vapid_public', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public_key' limit 1),
    'vapid_private',(select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private_key' limit 1));
$$;
revoke execute on function public.push_config() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.push_config() to service_role;
  end if;
end $$;

-- ---------- who ----------
-- active people with one of these roles; employees only of p_branch when given
create or replace function public.push_people(p_roles text[], p_branch text default null)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from profiles
   where active and removed_at is null and role::text = any (p_roles)
     and (role::text <> 'employee' or p_branch is null or branch_id = p_branch);
$$;

-- ---------- send ----------
create or replace function public.push_send(p_users uuid[], p_kind text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare users uuid[]; secret text;
begin
  if coalesce(current_setting('rital.restore', true), '') = 'on' then return; end if;
  select array_agg(distinct u) into users from unnest(p_users) u
   where u is not null and u is distinct from auth.uid()
     and exists (select 1 from push_tokens t where t.user_id = u);
  if users is null then return; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_secret' limit 1;
  if secret is null then return; end if;
  perform net.http_post(
    url := 'https://syobaadjnsuqpydrjudr.supabase.co/functions/v1/push',
    body := jsonb_build_object('users', to_jsonb(users), 'kind', p_kind, 'data', p_data,
                               'by', (select full_name from profiles where id = auth.uid())),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret));
exception when others then
  raise warning 'push_send failed: %', sqlerrm;   -- never block the real action
end $$;
revoke execute on function public.push_send(uuid[], text, jsonb) from public, anon, authenticated;
revoke execute on function public.push_people(text[], text) from public, anon, authenticated;

-- ---------- ✏️ 💰 permission requests and answers ----------
create or replace function public.push_on_edit_access() returns trigger
language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where id = new.order_id;
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform push_send(push_people(array['owner', 'supervisor']), 'access_request',
      jsonb_build_object('order_id', new.order_id, 'order_no', o.order_no, 'access', new.kind,
                         'who', (select full_name from profiles where id = new.requested_by),
                         'from', (select name from branches where id = coalesce(new.from_branch, o.branch_id)),
                         'to', (select name from branches where id = new.to_branch)));
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('granted', 'refused') then
    perform push_send(array[new.requested_by], 'access_answer',
      jsonb_build_object('order_id', new.order_id, 'order_no', o.order_no, 'access', new.kind,
                         'granted', new.status = 'granted',
                         'from', (select name from branches where id = new.from_branch),
                         'to', (select name from branches where id = new.to_branch)));
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists zz_push on public.edit_access;
create trigger zz_push after insert or update on public.edit_access
  for each row execute function public.push_on_edit_access();

-- ---------- 🆕 new order · 📦 in stock · ✅ delivered ----------
create or replace function public.push_on_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  d := jsonb_build_object('order_id', new.id, 'order_no', new.order_no, 'client', new.client_name,
                          'branch', (select name from branches where id = new.branch_id));
  if tg_op = 'INSERT' then
    perform push_send(push_people(array['owner', 'supervisor', 'worker', 'accountant']) ||
                      push_people(array['employee'], new.branch_id), 'new_order', d);
  elsif new.status is distinct from old.status and new.status::text = 'in_stock' then
    perform push_send(push_people(array['delivery']) || array[new.created_by], 'in_stock', d);
  elsif new.status is distinct from old.status and new.status::text = 'delivered' then
    perform push_send(array[new.created_by], 'delivered', d);
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists zz_push on public.orders;
create trigger zz_push after insert or update of status on public.orders
  for each row execute function public.push_on_order();

-- ---------- 📥 warehouse arrival ----------
create or replace function public.push_on_arrival() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform push_send(push_people(array['owner', 'supervisor', 'worker']), 'arrival',
    jsonb_build_object('arrival_id', new.id, 'arrival_no', new.arrival_no,
                       'factory', (select name from factories where id = new.factory_id)));
  return null;
exception when others then return null;
end $$;
drop trigger if exists zz_push on public.stock_arrivals;
create trigger zz_push after insert on public.stock_arrivals
  for each row execute function public.push_on_arrival();

-- ---------- ➡️ warehouse send-out to a showroom or a client order ----------
create or replace function public.push_on_send() returns trigger
language plpgsql security definer set search_path = public as $$
declare it stock_arrival_items; o orders;
begin
  select * into it from stock_arrival_items where id = new.arrival_item_id;
  if new.kind = 'showroom' then
    perform push_send(push_people(array['employee'], new.to_branch), 'stock_showroom',
      jsonb_build_object('item', split_part(it.name, E'\n', 1), 'qty', new.qty,
                         'branch', (select name from branches where id = new.to_branch)));
  elsif new.kind = 'client' then
    select * into o from orders where id = new.to_order;
    perform push_send(push_people(array['employee'], o.branch_id) || array[o.created_by], 'stock_client',
      jsonb_build_object('item', split_part(it.name, E'\n', 1), 'qty', new.qty,
                         'order_id', o.id, 'order_no', o.order_no, 'client', o.client_name));
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists zz_push on public.stock_moves;
create trigger zz_push after insert on public.stock_moves
  for each row execute function public.push_on_send();
