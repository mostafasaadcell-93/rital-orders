-- =====================================================================
-- 0027: two dates per order
--   delivery_date (already there) = 🚚 CLIENT delivery date: when the client gets it
--   factory_date  (new)           = 🏭 FACTORY delivery date: when the factory brings it to the stock
--   Neither is ever printed on a PDF. Each has its own 📅 calendar in the app.
--   The employee 30-minute lock and the order history cover the new date too.
-- Safe to re-run.
-- =====================================================================
alter table public.orders add column if not exists factory_date date;
create index if not exists orders_factory_date_idx on public.orders (factory_date);
create index if not exists orders_delivery_date_idx on public.orders (delivery_date);

-- employees: after their 30 minutes, the factory date is locked like the rest of the details
create or replace function public.guard_employee_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(is_owner(), false) or not coalesce(is_employee(), false) then return new; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();   -- nobody fakes who created it
    new.created_at := now();        -- nor when (that starts the 30 minutes)
    return new;
  end if;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  if (new.client_name, new.title, new.notes, new.delivery_date, new.factory_date, new.branch_id, new.status)
     is distinct from (old.client_name, old.title, old.notes, old.delivery_date, old.factory_date, old.branch_id, old.status)
     and edit_level(old.id) = 'none' then
    raise exception 'EDIT_LOCKED';
  end if;
  return new;
end $$;

-- history: changing the factory date shows as "edited" too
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
  if (new.client_name, new.title, new.notes, new.delivery_date, new.factory_date)
     is distinct from (old.client_name, old.title, old.notes, old.delivery_date, old.factory_date) then
    insert into order_events (order_id, kind, by_user, prev_taker) values (new.id, 'edited', auth.uid(), old.taken_by);
  end if;
  if new.driver_id is distinct from old.driver_id then
    insert into order_events (order_id, kind, by_user, note)
    values (new.id, case when new.driver_id is null then 'driver_removed' else 'driver_set' end, auth.uid(),
            (select name from drivers where id = coalesce(new.driver_id, old.driver_id)));
  end if;
  return new;
end $$;

-- trigger functions are never called by hand (same as 0026)
revoke execute on function public.guard_employee_order(), public.orders_log() from public, anon, authenticated;
