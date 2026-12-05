-- =====================================================================
-- 0004: owners can create their own account with an invite code
-- Run once (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================
create table if not exists public.app_settings (
  key    text primary key,
  value  text not null
);
alter table public.app_settings enable row level security;
drop policy if exists "owner only settings" on public.app_settings;
create policy "owner only settings" on public.app_settings
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- at most 3 owners (change the number here if he ever needs more)
insert into public.app_settings (key, value) values ('max_owners', '3')
on conflict (key) do nothing;
-- 'owner_code' is set by an owner from "My account" in the app; until then sign-up is closed.
