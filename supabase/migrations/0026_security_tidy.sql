-- =====================================================================
-- 0026 (was 0022): tidy-up from Supabase's security / performance checker (no behaviour change for the app)
--   1. nobody who is NOT signed in can call any of our database functions
--      (they returned "false"/nothing anyway, now they can't be called at all);
--      trigger functions can't be called by anyone directly
--   2. fixed search_path on the 7 helper functions that didn't have one
--   3. 3 rules use "(select auth.uid())" so it's worked out once per query, not once per row
-- Safe to re-run.
-- =====================================================================
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.prorettype = 'trigger'::regtype as is_trigger
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.is_trigger then
      execute format('revoke execute on function %s from authenticated', f.sig);   -- triggers still fire normally
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

alter function public.deposit_review_reset() set search_path = public;
alter function public.payment_review_reset() set search_path = public;
alter function public.photo_order(text) set search_path = public;
alter function public.search_norm(text) set search_path = public;
alter function public.name_skel(text) set search_path = public;
alter function public.sounds_like(text, text) set search_path = public;
alter function public.phone_core(text) set search_path = public;

drop policy if exists "staff read profiles" on public.profiles;
create policy "staff read profiles" on public.profiles for select to authenticated
  using (public.is_staff() or id = (select auth.uid()));
drop policy if exists "owner and writer read reports" on public.staff_reports;
create policy "owner and writer read reports" on public.staff_reports for select to authenticated
  using (public.is_owner() or by_user = (select auth.uid()));
drop policy if exists "owner and asker read access" on public.edit_access;
create policy "owner and asker read access" on public.edit_access for select to authenticated
  using (public.is_owner() or requested_by = (select auth.uid()));
