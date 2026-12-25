-- 🚚 The worker says which driver took it:
--   • "Packaged & on the truck" (mark_delivered) now takes the driver (kept if not given: old phones)
--   • warehouse send-outs (stock_moves) remember the driver that carried them
--   • workers can add a new driver to the list
-- Safe to run more than once.

-- 1) mark_delivered(order, driver)
drop function if exists public.mark_delivered(uuid);
create or replace function public.mark_delivered(p_order uuid, p_driver uuid default null) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders;
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  if p_driver is not null and not exists (select 1 from drivers where id = p_driver) then raise exception 'NOT_FOUND'; end if;
  perform set_config('rital.quiet_take', 'on', true);
  update orders set status = 'delivered', delivered_at = now(),
                    taken_by = coalesce(taken_by, auth.uid()), taken_at = coalesce(taken_at, now()),
                    driver_set_at = case when p_driver is not null and p_driver is distinct from driver_id then now() else driver_set_at end,
                    driver_id = coalesce(p_driver, driver_id)
   where id = p_order and status = 'in_stock'
  returning * into r;
  perform set_config('rital.quiet_take', 'off', true);
  if r.id is null then raise exception 'NOT_YOURS_OR_WRONG_STEP'; end if;
  return r;
end $$;
revoke execute on function public.mark_delivered(uuid, uuid) from public, anon;
grant execute on function public.mark_delivered(uuid, uuid) to authenticated;

-- 2) the driver of a warehouse send-out
alter table public.stock_moves add column if not exists driver_id uuid references public.drivers (id) on delete set null;

create or replace function public.set_move_driver(p_move bigint, p_driver uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_send_stock() then raise exception 'NOT_ALLOWED'; end if;
  if p_driver is not null and not exists (select 1 from drivers where id = p_driver) then raise exception 'NOT_FOUND'; end if;
  update stock_moves set driver_id = p_driver where id = p_move and undone_at is null;
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;
revoke execute on function public.set_move_driver(bigint, uuid) from public, anon;
grant execute on function public.set_move_driver(bigint, uuid) to authenticated;

-- 3) workers (and whoever sends stock out) can add a driver; everyone who sends stock can read the list
drop policy if exists "workers add drivers" on public.drivers;
create policy "workers add drivers" on public.drivers for insert to authenticated
  with check (public.is_worker() or public.can_send_stock());
drop policy if exists "senders read drivers" on public.drivers;
create policy "senders read drivers" on public.drivers for select to authenticated
  using (public.can_send_stock());
