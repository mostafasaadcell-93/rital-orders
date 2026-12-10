-- =====================================================================
-- 0011: drivers
--   * a shared list of drivers (name + phone), starts empty
--   * the owner AND the employees choose (or add) the driver of an order, at any status
--   * the owner's 🚚 Drivers tab shows every driver's orders
--   * every driver change is written in the order's history
-- Run once after 0010 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================
create table if not exists public.drivers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) >= 2),
  phone       text,
  active      boolean not null default true,
  created_by  uuid references public.profiles (id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index if not exists drivers_name_unique on public.drivers (lower(trim(name)));

alter table public.orders add column if not exists driver_id uuid references public.drivers (id) on delete set null;
alter table public.orders add column if not exists driver_set_at timestamptz;
create index if not exists orders_driver_idx on public.orders (driver_id);

alter table public.drivers enable row level security;
drop policy if exists "managers read drivers" on public.drivers;
drop policy if exists "managers add drivers"  on public.drivers;
drop policy if exists "owner edits drivers"   on public.drivers;
drop policy if exists "owner deletes drivers" on public.drivers;
create policy "managers read drivers" on public.drivers for select to authenticated using (public.is_manager());
create policy "managers add drivers"  on public.drivers for insert to authenticated with check (public.is_manager());
create policy "owner edits drivers"   on public.drivers for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner deletes drivers" on public.drivers for delete to authenticated using (public.is_owner());

-- the driver of an order: set by the owner / the branch's employees (same rule as editing the order)
create or replace function public.set_order_driver(p_order uuid, p_driver uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_manage_branch(order_branch(p_order)) then raise exception 'NOT_ALLOWED'; end if;
  if p_driver is not null and not exists (select 1 from drivers where id = p_driver) then raise exception 'NOT_FOUND'; end if;
  update orders set driver_id = p_driver, driver_set_at = case when p_driver is null then null else now() end
   where id = p_order and driver_id is distinct from p_driver;
end $$;
revoke execute on function public.set_order_driver(uuid, uuid) from public, anon;
grant execute on function public.set_order_driver(uuid, uuid) to authenticated;

-- history: "Driver: Ahmad" / "Driver removed"
create or replace function public.orders_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into order_events (order_id, kind, by_user) values (new.id, 'created', auth.uid());
    return new;
  end if;
  if new.taken_by is distinct from old.taken_by
     and coalesce(current_setting('rital.quiet_take', true), '') <> 'on' then
    insert into order_events (order_id, kind, by_user, prev_taker)
    values (new.id, case when new.taken_by is null then 'released' else 'taken' end, auth.uid(), old.taken_by);
  end if;
  if new.status is distinct from old.status then
    insert into order_events (order_id, kind, by_user, prev_taker) values (new.id, new.status::text, auth.uid(), old.taken_by);
  end if;
  if (new.client_name, new.title, new.notes, new.delivery_date)
     is distinct from (old.client_name, old.title, old.notes, old.delivery_date) then
    insert into order_events (order_id, kind, by_user, prev_taker) values (new.id, 'edited', auth.uid(), old.taken_by);
  end if;
  if new.driver_id is distinct from old.driver_id then
    insert into order_events (order_id, kind, by_user, note)
    values (new.id, case when new.driver_id is null then 'driver_removed' else 'driver_set' end, auth.uid(),
            (select name from drivers where id = coalesce(new.driver_id, old.driver_id)));
  end if;
  return new;
end $$;
