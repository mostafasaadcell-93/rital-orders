-- =====================================================================
-- 0023: 🚚 Delivery supervisor: a new account whose only job is choosing the driver of each order.
--   * sees every order of the 3 branches (products, status, delivery date, client address + phone),
--     NEVER prices or money
--   * chooses / changes / removes the driver of any order, and can add new drivers
--   * the owner and the supervisor still can (for emergencies); EMPLOYEES CAN'T ANYMORE
-- Run once after 0022 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

alter type public.app_role add value if not exists 'delivery';

create or replace function public.is_delivery() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role::text = 'delivery' and active);
$$;
revoke execute on function public.is_delivery() from public, anon;
grant execute on function public.is_delivery() to authenticated;

-- reading orders / products / history / photos / search: + the delivery supervisor (all branches)
create or replace function public.can_read_branch(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_owner() or public.is_worker() or public.is_delivery() or (b is not null and b = public.my_branch()), false);
$$;

-- drivers: everyone on an order can see the name; only owner / supervisor / delivery supervisor add drivers
drop policy if exists "delivery reads drivers" on public.drivers;
create policy "delivery reads drivers" on public.drivers for select to authenticated using (public.is_delivery());
drop policy if exists "managers add drivers" on public.drivers;
drop policy if exists "dispatch adds drivers" on public.drivers;
create policy "dispatch adds drivers" on public.drivers for insert to authenticated
  with check (public.is_owner() or public.is_delivery());

-- choosing the driver: owner / supervisor / delivery supervisor only (no more employees)
create or replace function public.set_order_driver(p_order uuid, p_driver uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_owner() or is_delivery(), false) then raise exception 'NOT_ALLOWED'; end if;
  if not exists (select 1 from orders where id = p_order) then raise exception 'NOT_FOUND'; end if;
  if p_driver is not null and not exists (select 1 from drivers where id = p_driver) then raise exception 'NOT_FOUND'; end if;
  update orders set driver_id = p_driver, driver_set_at = case when p_driver is null then null else now() end
   where id = p_order and driver_id is distinct from p_driver;
end $$;
revoke execute on function public.set_order_driver(uuid, uuid) from public, anon;
grant execute on function public.set_order_driver(uuid, uuid) to authenticated;

-- where to deliver: client address + phone only (no prices), for the delivery supervisor (and the owner)
create or replace function public.delivery_info(p_ids uuid[]) returns table (order_id uuid, client_phone text, client_address text)
language sql stable security definer set search_path = public as $$
  select p.order_id, p.client_phone, p.client_address
    from order_private p
   where p.order_id = any (p_ids) and coalesce(public.is_delivery() or public.is_owner(), false);
$$;
revoke execute on function public.delivery_info(uuid[]) from public, anon;
grant execute on function public.delivery_info(uuid[]) to authenticated;
