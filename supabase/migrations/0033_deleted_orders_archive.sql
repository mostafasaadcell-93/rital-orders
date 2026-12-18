-- =====================================================================
-- 0033: 🗑️ No more permanent loss when an order is deleted
--   * Before an order is deleted, the database saves a full copy in deleted_orders:
--     the order, its products, client details (phones, address, money), payments,
--     history, factory PDF records and permission requests.
--   * restore_deleted_order(id) puts it all back exactly as it was (owner / supervisor).
--   * Links from the warehouse (send-outs to that order) and staff reports are re-attached.
--   * A factory with factory-PDF records can no longer be deleted (it would erase them);
--     factories are switched off in the app instead, which keeps everything.
-- Safe to re-run.
-- =====================================================================

create table if not exists public.deleted_orders (
  id           bigint generated always as identity primary key,
  order_id     uuid not null,
  order_no     text,
  branch_id    text,
  client_name  text,
  deleted_by   uuid,
  deleted_at   timestamptz not null default now(),
  restored_by  uuid,
  restored_at  timestamptz,
  data         jsonb not null
);
create index if not exists deleted_orders_at_idx on public.deleted_orders (deleted_at desc);
create index if not exists deleted_orders_order_idx on public.deleted_orders (order_id);
alter table public.deleted_orders enable row level security;
drop policy if exists "owner reads deleted orders" on public.deleted_orders;
create policy "owner reads deleted orders" on public.deleted_orders for select using (public.is_owner());
-- no insert / update / delete policies: only the trigger and the restore function write here

-- ---------- the safety copy, taken just before the delete (children still exist at this point) ----------
create or replace function public.archive_deleted_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into deleted_orders (order_id, order_no, branch_id, client_name, deleted_by, data)
  values (old.id, old.order_no, old.branch_id, old.client_name, auth.uid(), jsonb_build_object(
    'order',         to_jsonb(old),
    'items',         coalesce((select jsonb_agg(to_jsonb(i) order by i.position) from order_items i where i.order_id = old.id), '[]'::jsonb),
    'private',       (select to_jsonb(p) from order_private p where p.order_id = old.id),
    'payments',      coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from order_payments x where x.order_id = old.id), '[]'::jsonb),
    'events',        coalesce((select jsonb_agg(to_jsonb(e) order by e.id) from order_events e where e.order_id = old.id), '[]'::jsonb),
    'factory_sends', coalesce((select jsonb_agg(to_jsonb(f)) from factory_sends f where f.order_id = old.id), '[]'::jsonb),
    'edit_access',   coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from edit_access a where a.order_id = old.id), '[]'::jsonb),
    'stock_moves',   coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'to_order_item', m.to_order_item))
                                 from stock_moves m where m.to_order = old.id), '[]'::jsonb),
    'staff_reports', coalesce((select jsonb_agg(r.id) from staff_reports r where r.order_id = old.id), '[]'::jsonb)
  ));
  return old;
end $$;
drop trigger if exists aa_archive_before_delete on public.orders;
create trigger aa_archive_before_delete before delete on public.orders
  for each row execute function public.archive_deleted_order();

-- ---------- triggers stay out of the way while an order is restored ----------
-- keep the original order number (no new number, the counter does not move)
create or replace function public.assign_order_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; s text;
begin
  if coalesce(current_setting('rital.restore', true), '') = 'on' and new.order_no is not null then return new; end if;
  insert into order_counters (branch_id, last) values (new.branch_id, 1)
  on conflict (branch_id) do update set last = order_counters.last + 1
  returning last into n;
  select short into s from branches where id = new.branch_id;
  new.order_no := s || '-' || lpad(n::text, 4, '0');
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end $$;

-- no "created" entry: the original history comes back as it was
create or replace function public.orders_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rital.restore', true), '') = 'on' then return new; end if;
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

-- payments come back with their real name and time (not the restorer's)
create or replace function public.guard_employee_payments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rital.restore', true), '') = 'on' then return coalesce(new, old); end if;
  -- EVERY new payment (anyone: employee, owner, supervisor) is saved in the name of who records it,
  -- at the real date and time. Nobody can type another name or another date.
  if tg_op = 'INSERT' then
    new.by_user := coalesce(auth.uid(), new.by_user);
    new.paid_at := now();
  end if;
  if tg_op = 'UPDATE' then          -- a correction keeps the original name and time
    new.by_user := old.by_user;
    new.paid_at := old.paid_at;
  end if;
  if coalesce(is_owner(), false) or not coalesce(is_employee(), false) then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    if public.order_branch(new.order_id) is distinct from my_branch() then raise exception 'NOT_YOUR_BRANCH'; end if;
    return new;
  end if;
  if edit_level(coalesce(new.order_id, old.order_id)) not in ('all', 'money') then raise exception 'MONEY_LOCKED'; end if;
  return coalesce(new, old);
end $$;

-- ---------- ♻️ restore ----------
create or replace function public.restore_deleted_order(p_id bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare d deleted_orders; o orders;
begin
  if not coalesce(is_owner(), false) then raise exception 'NOT_ALLOWED'; end if;
  select * into d from deleted_orders where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if d.restored_at is not null or exists (select 1 from orders where id = d.order_id) then raise exception 'ALREADY_RESTORED'; end if;
  o := jsonb_populate_record(null::orders, d.data->'order');
  if exists (select 1 from orders where order_no = o.order_no) then raise exception 'ORDER_NO_TAKEN'; end if;

  perform set_config('rital.restore', 'on', true);
  insert into orders select o.*;
  insert into order_items select * from jsonb_populate_recordset(null::order_items, d.data->'items');
  if jsonb_typeof(d.data->'private') = 'object' then
    insert into order_private select * from jsonb_populate_record(null::order_private, d.data->'private');
  end if;
  insert into order_payments overriding system value
    select * from jsonb_populate_recordset(null::order_payments, d.data->'payments');
  delete from order_events where order_id = d.order_id;            -- anything a trigger wrote on the way
  insert into order_events overriding system value
    select * from jsonb_populate_recordset(null::order_events, d.data->'events');
  insert into factory_sends select * from jsonb_populate_recordset(null::factory_sends, d.data->'factory_sends')
    where factory_id in (select id from factories);
  insert into edit_access select * from jsonb_populate_recordset(null::edit_access, d.data->'edit_access');
  update stock_moves m set to_order = d.order_id, to_order_item = nullif(x->>'to_order_item', '')::uuid
    from jsonb_array_elements(d.data->'stock_moves') x where m.id = (x->>'id')::bigint and m.to_order is null;
  update staff_reports set order_id = d.order_id
   where order_id is null and id in (select (x #>> '{}')::bigint from jsonb_array_elements(d.data->'staff_reports') x);
  -- the status the order had (a trigger may have re-checked it while products came back)
  update orders set status = o.status, received_at = o.received_at, delivered_at = o.delivered_at where id = d.order_id;
  perform set_config('rital.restore', 'off', true);

  insert into order_events (order_id, kind, by_user) values (d.order_id, 'restored', auth.uid());
  update deleted_orders set restored_at = now(), restored_by = auth.uid() where id = p_id;
  return d.order_id;
end $$;
revoke execute on function public.restore_deleted_order(bigint) from public, anon;
grant execute on function public.restore_deleted_order(bigint) to authenticated;

-- ---------- factories: never erase their PDF history ----------
alter table public.factory_sends drop constraint if exists factory_sends_factory_id_fkey;
alter table public.factory_sends add constraint factory_sends_factory_id_fkey
  foreign key (factory_id) references public.factories (id) on delete restrict;
