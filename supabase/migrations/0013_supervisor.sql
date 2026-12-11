-- =====================================================================
-- 0013: the supervisor (the owner's assistant when the owner isn't available)
--   * a new kind of account: "supervisor" (username + PIN)
--   * can do EVERYTHING the owner can in the app: all branches, prices, payments,
--     deleting orders, factories, drivers, the team (workers / employees / accountant)
--   * two limits (checked in the manage-workers function): only the owner creates, changes
--     or removes supervisors, and nobody but the owner touches the owner's account
-- Run once after 0012 (Dashboard -> SQL Editor). Safe to re-run.
-- Then update the manage-workers Edge Function.
-- =====================================================================
alter type public.app_role add value if not exists 'supervisor';

-- every "owner only" rule in the database now also lets the supervisor through
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role::text in ('owner', 'supervisor') and active);
$$;
