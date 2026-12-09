-- =====================================================================
-- 0008: per-product tracking
--   * every product has a source factory (chosen when the order is created)
--   * the worker switches ON each product when it arrives from its factory;
--     when ALL products are ON the order becomes "In Stock" by itself
--     (switching one OFF again puts it back to "Pending")
--   * the worker can report a problem on a product -> the owner sees it live
--   * no more "Take this order": the worker works on any order directly
-- Run once after 0007 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

-- ---------- products: factory, received, problem ----------
alter table public.order_items add column if not exists factory_id  uuid references public.factories (id) on delete set null;
alter table public.order_items add column if not exists received_at timestamptz;
alter table public.order_items add column if not exists received_by uuid references public.profiles (id);
alter table public.order_items add column if not exists issue       text;
alter table public.order_items add column if not exists issue_at    timestamptz;
alter table public.order_items add column if not exists issue_by    uuid references public.profiles (id);

-- history lines can point at one product and carry a message
alter table public.order_events add column if not exists item_id uuid references public.order_items (id) on delete set null;
alter table public.order_events add column if not exists note    text;

-- workers see which factory each product comes from (names only matter to them)
drop policy if exists "workers read factories" on public.factories;
create policy "workers read factories" on public.factories for select to authenticated using (public.is_worker());

-- ---------- history: no "took the order" line when the worker just starts working ----------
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
  return new;
end $$;

-- ---------- worker: switch one product ON / OFF ----------
create or replace function public.set_item_received(p_item uuid, p_on boolean) returns public.orders
language plpgsql security definer set search_path = public as $$
declare it order_items; o orders; total int; got int;
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  select * into it from order_items where id = p_item;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into o from orders where id = it.order_id for update;   -- one change at a time per order
  if o.status = 'delivered' then raise exception 'ALREADY_DELIVERED'; end if;

  if p_on and it.received_at is null then
    update order_items set received_at = now(), received_by = auth.uid() where id = p_item;
    insert into order_events (order_id, kind, by_user, item_id) values (o.id, 'item_received', auth.uid(), p_item);
  elsif not p_on and it.received_at is not null then
    update order_items set received_at = null, received_by = null where id = p_item;
    insert into order_events (order_id, kind, by_user, item_id) values (o.id, 'item_unreceived', auth.uid(), p_item);
  end if;

  select count(*), count(received_at) into total, got from order_items where order_id = o.id;
  perform set_config('rital.quiet_take', 'on', true);
  update orders set
      taken_by    = coalesce(taken_by, auth.uid()),
      taken_at    = coalesce(taken_at, now()),
      status      = case when total > 0 and got = total then 'in_stock'::order_status else 'pending'::order_status end,
      received_at = case when total > 0 and got = total then coalesce(received_at, now()) end
    where id = o.id
    returning * into o;
  perform set_config('rital.quiet_take', 'off', true);
  return o;
end $$;

-- ---------- worker (or manager): report / clear a problem on one product ----------
create or replace function public.report_item_issue(p_item uuid, p_msg text) returns void
language plpgsql security definer set search_path = public as $$
declare it order_items; msg text := nullif(trim(coalesce(p_msg, '')), '');
begin
  select * into it from order_items where id = p_item;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not (is_worker() or can_manage_branch(order_branch(it.order_id))) then raise exception 'NOT_ALLOWED'; end if;
  if msg is null then raise exception 'EMPTY_MESSAGE'; end if;
  update order_items set issue = left(msg, 1000), issue_at = now(), issue_by = auth.uid() where id = p_item;
  insert into order_events (order_id, kind, by_user, item_id, note) values (it.order_id, 'item_issue', auth.uid(), p_item, left(msg, 1000));
  update orders set updated_at = now() where id = it.order_id;   -- lists refresh live
end $$;

create or replace function public.clear_item_issue(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare it order_items;
begin
  select * into it from order_items where id = p_item;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not (is_worker() or can_manage_branch(order_branch(it.order_id))) then raise exception 'NOT_ALLOWED'; end if;
  if it.issue is null then return; end if;
  update order_items set issue = null, issue_at = null, issue_by = null where id = p_item;
  insert into order_events (order_id, kind, by_user, item_id, note) values (it.order_id, 'item_issue_fixed', auth.uid(), p_item, it.issue);
  update orders set updated_at = now() where id = it.order_id;
end $$;

-- ---------- the order-level buttons: no "take" needed any more ----------
-- (only used for an order with no products; normally the switches do it)
create or replace function public.mark_received(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders;
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  if exists (select 1 from order_items where order_id = p_order and received_at is null) then
    raise exception 'NOT_ALL_RECEIVED';
  end if;
  perform set_config('rital.quiet_take', 'on', true);
  update orders set status = 'in_stock', received_at = now(),
                    taken_by = coalesce(taken_by, auth.uid()), taken_at = coalesce(taken_at, now())
   where id = p_order and status = 'pending'
  returning * into r;
  perform set_config('rital.quiet_take', 'off', true);
  if r.id is null then raise exception 'NOT_YOURS_OR_WRONG_STEP'; end if;
  return r;
end $$;

create or replace function public.mark_delivered(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders;
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  perform set_config('rital.quiet_take', 'on', true);
  update orders set status = 'delivered', delivered_at = now(),
                    taken_by = coalesce(taken_by, auth.uid()), taken_at = coalesce(taken_at, now())
   where id = p_order and status = 'in_stock'
  returning * into r;
  perform set_config('rital.quiet_take', 'off', true);
  if r.id is null then raise exception 'NOT_YOURS_OR_WRONG_STEP'; end if;
  return r;
end $$;

revoke execute on function public.set_item_received(uuid, boolean), public.report_item_issue(uuid, text),
  public.clear_item_issue(uuid) from public, anon;
grant execute on function public.set_item_received(uuid, boolean), public.report_item_issue(uuid, text),
  public.clear_item_issue(uuid) to authenticated;

-- ---------- adding / removing a product re-checks the order ----------
-- e.g. a new product added to an "In Stock" order puts it back to "Pending" until it arrives
create or replace function public.items_recheck() returns trigger
language plpgsql security definer set search_path = public as $$
declare oid uuid := coalesce(new.order_id, old.order_id); total int; got int; want order_status;
begin
  select count(*), count(received_at) into total, got from order_items where order_id = oid;
  if total = 0 then return null; end if;
  want := case when got = total then 'in_stock' else 'pending' end;
  update orders set status = want, received_at = case when want = 'in_stock' then coalesce(received_at, now()) end
   where id = oid and status <> 'delivered' and status <> want;
  return null;
end $$;
drop trigger if exists items_recheck on public.order_items;
create trigger items_recheck after insert or delete on public.order_items
  for each row execute function public.items_recheck();

-- ---------- orders that were already received: their products count as received ----------
update public.order_items i set received_at = coalesce(o.received_at, o.delivered_at, now())
  from public.orders o
 where o.id = i.order_id and o.status in ('in_stock', 'delivered') and i.received_at is null;
