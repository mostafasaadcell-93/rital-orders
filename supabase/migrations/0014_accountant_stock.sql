-- =====================================================================
-- 0014: the accountant can also WATCH the stock (read only)
--   what the worker does: products received from the factories, problems, deliveries,
--   notes to the owner, the order history, the factory of each product and the photos.
--   Still look only: nothing here lets her change anything.
-- Run once after 0013 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================
drop policy if exists "accountant reads events"    on public.order_events;
drop policy if exists "accountant reads factories" on public.factories;
drop policy if exists "accountant views photos"    on storage.objects;
create policy "accountant reads events"    on public.order_events for select to authenticated using (public.is_accountant());
create policy "accountant reads factories" on public.factories    for select to authenticated using (public.is_accountant());
create policy "accountant views photos"    on storage.objects     for select to authenticated
  using (bucket_id = 'order-photos' and public.is_accountant());

-- ---------- safety fix ----------
-- For an account with no branch (the accountant) these checks answered "unknown" (NULL) instead of
-- "no", and "if not (unknown)" doesn't stop anything in a function. Always a plain yes / no now.
create or replace function public.can_manage_branch(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_owner() or (b is not null and b = public.my_branch()), false);
$$;
create or replace function public.can_read_branch(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_owner() or public.is_worker() or (b is not null and b = public.my_branch()), false);
$$;
