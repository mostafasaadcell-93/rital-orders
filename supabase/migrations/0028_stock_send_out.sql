-- =====================================================================
-- 0028: 📥 Warehouse → ➡️ Send out
--   * An arrival no longer says where its products go. They wait in the warehouse as 🟡 Available.
--   * "Send out" (owner, supervisor, worker, employees for their own branch) moves some or all of a
--     product to 🏬 a showroom, or to 👤 a client order (the order's product gets ✅ received).
--   * Every move is kept with who / when. Owner, supervisor and worker can undo one (kept as "undone").
--   * Arrivals saved before this (they had a branch) count as already sent to that showroom.
--   * Employees now see every arrival (they can send stock to their own branch).
-- Safe to re-run.
-- =====================================================================

create table if not exists public.stock_moves (
  id               bigint generated always as identity primary key,
  arrival_item_id  uuid not null references public.stock_arrival_items (id) on delete restrict,
  qty              int not null check (qty between 1 and 9999),
  kind             text not null check (kind in ('showroom', 'client')),
  to_branch        text not null references public.branches (id),   -- the showroom, or the client order's branch
  to_order         uuid references public.orders (id) on delete set null,
  to_order_item    uuid references public.order_items (id) on delete set null,
  order_no         text,      -- kept even if the order goes away
  client_name      text,
  ticked           boolean not null default false,   -- we switched the order's product to ✅ received
  added            boolean not null default false,   -- we added it as a new product on the order
  note             text,
  by_user          uuid references public.profiles (id) default auth.uid(),
  at               timestamptz not null default now(),
  undone_by        uuid references public.profiles (id),
  undone_at        timestamptz
);
create index if not exists stock_moves_item_idx on public.stock_moves (arrival_item_id);
create index if not exists stock_moves_order_idx on public.stock_moves (to_order);
create index if not exists stock_moves_branch_idx on public.stock_moves (to_branch, at desc);

-- ---------- who sees the warehouse ----------
create or replace function public.can_see_arrivals() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_owner() or public.is_worker() or public.is_accountant() or public.is_employee(), false);
$$;
-- who can press "Send out": owner / supervisor / worker, and employees (their own branch, checked below)
create or replace function public.can_send_stock() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_owner() or public.is_worker() or public.is_employee(), false);
$$;
revoke execute on function public.can_see_arrivals(), public.can_send_stock() from public, anon;
grant execute on function public.can_see_arrivals(), public.can_send_stock() to authenticated;

drop policy if exists "read arrivals" on public.stock_arrivals;
create policy "read arrivals" on public.stock_arrivals for select to authenticated using (public.can_see_arrivals());
drop policy if exists "read arrival items" on public.stock_arrival_items;
create policy "read arrival items" on public.stock_arrival_items for select to authenticated using (public.can_see_arrivals());

alter table public.stock_moves enable row level security;
drop policy if exists "read stock moves" on public.stock_moves;
create policy "read stock moves" on public.stock_moves for select to authenticated using (public.can_see_arrivals());
-- writing only through send_stock / undo_stock_move

-- 🟡 what is still in the warehouse (rights follow the tables above)
create or replace view public.stock_available with (security_invoker = true) as
  select i.id as item_id, i.arrival_id, i.name, i.qty, i.color, i.dimensions, i.notes, i.photos,
         a.arrival_no, a.factory_id, a.received_at,
         i.qty - coalesce((select sum(m.qty) from public.stock_moves m where m.arrival_item_id = i.id and m.undone_at is null), 0)::int as left_qty
    from public.stock_arrival_items i
    join public.stock_arrivals a on a.id = i.arrival_id;
grant select on public.stock_available to authenticated;

-- ---------- the guards let these stock actions through (an employee sending the last product
--            to an old order of hers must be able to turn it 📦 In Stock) ----------
create or replace function public.guard_employee_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(is_owner(), false) or not coalesce(is_employee(), false) then return new; end if;
  if coalesce(current_setting('rital.stock_move', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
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

create or replace function public.guard_employee_items() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(is_owner(), false) or not coalesce(is_employee(), false) then return coalesce(new, old); end if;
  if coalesce(current_setting('rital.stock_move', true), '') = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if edit_level(old.order_id) = 'none' then raise exception 'EDIT_LOCKED'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if edit_level(new.order_id) = 'none' then raise exception 'EDIT_LOCKED'; end if;
    return new;
  end if;
  if (new.order_id, new.name, new.code, new.color, new.dimensions, new.custom_notes, new.qty, new.factory_id, new.photos, new.position)
     is distinct from (old.order_id, old.name, old.code, old.color, old.dimensions, old.custom_notes, old.qty, old.factory_id, old.photos, old.position)
     and edit_level(old.order_id) = 'none' then
    raise exception 'EDIT_LOCKED';
  end if;
  return new;
end $$;
revoke execute on function public.guard_employee_order(), public.guard_employee_items() from public, anon, authenticated;

-- an order's status after its products changed (same rule as the worker's ✅ switch)
create or replace function public.refresh_order_status(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; total int; got int;
begin
  select * into o from orders where id = p_order for update;
  if not found then return; end if;
  select count(*), count(received_at) into total, got from order_items where order_id = p_order;
  perform set_config('rital.quiet_take', 'on', true);
  update orders set
      taken_by     = case when is_worker() then coalesce(taken_by, auth.uid()) else taken_by end,
      taken_at     = case when is_worker() then coalesce(taken_at, now()) else taken_at end,
      status       = case when total > 0 and got = total then
                       (case when o.status = 'delivered' then 'delivered' else 'in_stock' end)::order_status
                     else 'pending'::order_status end,
      received_at  = case when total > 0 and got = total then coalesce(received_at, now()) end,
      delivered_at = case when total > 0 and got = total then delivered_at end
    where id = p_order;
  perform set_config('rital.quiet_take', 'off', true);
end $$;
revoke execute on function public.refresh_order_status(uuid) from public, anon, authenticated;

-- ---------- ➡️ Send out ----------
-- p_kind 'showroom': p_branch = the showroom.
-- p_kind 'client'  : p_order = the order, and EITHER p_order_item = which of its products this is
--                    (it gets ✅ received) OR p_add = true (added as a new ✅ product on the order).
create or replace function public.send_stock(p_item uuid, p_qty int, p_kind text, p_branch text,
                                             p_order uuid, p_order_item uuid, p_add boolean, p_note text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare it stock_arrival_items; arr stock_arrivals; o orders; oi order_items; left_qty int;
        mid bigint; new_item uuid; did_tick boolean := false; nxt int;
begin
  if not public.can_send_stock() then raise exception 'NOT_ALLOWED'; end if;
  select * into it from stock_arrival_items where id = p_item for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into arr from stock_arrivals where id = it.arrival_id;
  left_qty := it.qty - coalesce((select sum(qty) from stock_moves where arrival_item_id = p_item and undone_at is null), 0);
  if p_qty is null or p_qty < 1 or p_qty > left_qty then raise exception 'NOT_ENOUGH_LEFT'; end if;

  if p_kind = 'showroom' then
    if p_branch is null or not exists (select 1 from branches where id = p_branch) then raise exception 'CHOOSE_BRANCH'; end if;
    if not coalesce(is_owner() or is_worker(), false) and p_branch is distinct from my_branch() then raise exception 'NOT_YOUR_BRANCH'; end if;
    insert into stock_moves (arrival_item_id, qty, kind, to_branch, note)
    values (p_item, p_qty, 'showroom', p_branch, nullif(trim(coalesce(p_note, '')), '')) returning id into mid;
    return mid;
  end if;

  if p_kind <> 'client' then raise exception 'NOT_ALLOWED'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'CHOOSE_ORDER'; end if;
  if not coalesce(is_owner() or is_worker(), false) and o.branch_id is distinct from my_branch() then raise exception 'NOT_YOUR_BRANCH'; end if;
  if o.status = 'delivered' then raise exception 'ORDER_DELIVERED'; end if;

  perform set_config('rital.stock_move', 'on', true);
  if coalesce(p_add, false) then
    select coalesce(max(position), -1) + 1 into nxt from order_items where order_id = o.id;
    insert into order_items (order_id, position, name, color, dimensions, custom_notes, qty, photos, factory_id, received_at, received_by)
    values (o.id, nxt, it.name, it.color, it.dimensions, it.notes, p_qty, it.photos, arr.factory_id, now(), auth.uid())
    returning id into new_item;
    insert into order_events (order_id, kind, by_user, item_id, note)
    values (o.id, 'item_received', auth.uid(), new_item, 'From the warehouse ' || arr.arrival_no);
    did_tick := true;
  else
    select * into oi from order_items where id = p_order_item and order_id = o.id for update;
    if not found then raise exception 'CHOOSE_PRODUCT'; end if;
    new_item := oi.id;
    if oi.received_at is null then
      update order_items set received_at = now(), received_by = auth.uid() where id = oi.id;
      insert into order_events (order_id, kind, by_user, item_id, note)
      values (o.id, 'item_received', auth.uid(), oi.id, 'From the warehouse ' || arr.arrival_no);
      did_tick := true;
    end if;
  end if;
  perform refresh_order_status(o.id);
  perform set_config('rital.stock_move', 'off', true);

  insert into stock_moves (arrival_item_id, qty, kind, to_branch, to_order, to_order_item, order_no, client_name, ticked, added, note)
  values (p_item, p_qty, 'client', o.branch_id, o.id, new_item, o.order_no, o.client_name, did_tick, coalesce(p_add, false),
          nullif(trim(coalesce(p_note, '')), ''))
  returning id into mid;
  return mid;
end $$;

-- ---------- ↩️ Undo a send-out (owner / supervisor / worker). Kept in the history as "undone". ----------
create or replace function public.undo_stock_move(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare m stock_moves; o orders; still_there boolean;
begin
  if not coalesce(is_owner() or is_worker(), false) then raise exception 'NOT_ALLOWED'; end if;
  select * into m from stock_moves where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if m.undone_at is not null then return; end if;

  if m.kind = 'client' and m.to_order is not null and (m.ticked or m.added) then
    select * into o from orders where id = m.to_order for update;
    if found then
      if o.status = 'delivered' then raise exception 'ORDER_DELIVERED'; end if;
      select exists (select 1 from order_items where id = m.to_order_item) into still_there;
      perform set_config('rital.stock_move', 'on', true);
      if still_there and m.added then
        delete from order_items where id = m.to_order_item;
        insert into order_events (order_id, kind, by_user, note) values (o.id, 'edited', auth.uid(), 'Warehouse product taken back');
      elsif still_there then
        update order_items set received_at = null, received_by = null where id = m.to_order_item and received_at is not null;
        insert into order_events (order_id, kind, by_user, item_id, note)
        values (o.id, 'item_unreceived', auth.uid(), m.to_order_item, 'Back to the warehouse');
      end if;
      perform refresh_order_status(o.id);
      perform set_config('rital.stock_move', 'off', true);
    end if;
  end if;
  update stock_moves set undone_at = now(), undone_by = auth.uid() where id = p_id;
end $$;

revoke execute on function public.send_stock(uuid, int, text, text, uuid, uuid, boolean, text), public.undo_stock_move(bigint) from public, anon;
grant execute on function public.send_stock(uuid, int, text, text, uuid, uuid, boolean, text), public.undo_stock_move(bigint) to authenticated;

-- ---------- saving an arrival: no branch any more; products already sent out are protected ----------
create or replace function public.save_stock_arrival(p_id uuid, p_factory uuid, p_branch text, p_notes text, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare aid uuid := p_id; it jsonb; pos int := 0; keep uuid[] := '{}'; iid uuid; q int;
begin
  -- p_branch is ignored (kept so older app versions still save)
  if not public.can_write_arrivals() then raise exception 'NOT_ALLOWED'; end if;
  if p_factory is null or not exists (select 1 from factories where id = p_factory) then raise exception 'CHOOSE_FACTORY'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'NO_PRODUCTS'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where length(trim(coalesce(e ->> 'name', ''))) = 0) then
    raise exception 'PRODUCT_NAME_MISSING';
  end if;

  if aid is null then
    insert into stock_arrivals (factory_id, notes)
    values (p_factory, nullif(trim(coalesce(p_notes, '')), '')) returning id into aid;
  else
    update stock_arrivals set factory_id = p_factory, notes = nullif(trim(coalesce(p_notes, '')), ''),
           edited_by = auth.uid(), edited_at = now()
     where id = aid;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    iid := nullif(it ->> 'id', '')::uuid;
    q := greatest(1, coalesce((it ->> 'qty')::int, 1));
    if iid is not null and exists (select 1 from stock_arrival_items where id = iid and arrival_id = aid) then
      if q < coalesce((select sum(qty) from stock_moves where arrival_item_id = iid and undone_at is null), 0) then
        raise exception 'QTY_BELOW_SENT';
      end if;
      update stock_arrival_items set name = trim(it ->> 'name'), qty = q,
             color = nullif(trim(coalesce(it ->> 'color', '')), ''), dimensions = nullif(trim(coalesce(it ->> 'dimensions', '')), ''),
             notes = nullif(trim(coalesce(it ->> 'notes', '')), ''),
             photos = coalesce(array(select jsonb_array_elements_text(it -> 'photos')), '{}'), position = pos
       where id = iid;
    else
      insert into stock_arrival_items (arrival_id, name, qty, color, dimensions, notes, photos, position)
      values (aid, trim(it ->> 'name'), q,
              nullif(trim(coalesce(it ->> 'color', '')), ''), nullif(trim(coalesce(it ->> 'dimensions', '')), ''),
              nullif(trim(coalesce(it ->> 'notes', '')), ''),
              coalesce(array(select jsonb_array_elements_text(it -> 'photos')), '{}'), pos)
      returning id into iid;
    end if;
    keep := keep || iid;
    pos := pos + 1;
  end loop;
  if exists (select 1 from stock_arrival_items i where i.arrival_id = aid and not (i.id = any (keep))
              and exists (select 1 from stock_moves m where m.arrival_item_id = i.id)) then
    raise exception 'ALREADY_SENT';
  end if;
  delete from stock_arrival_items where arrival_id = aid and not (id = any (keep));
  return aid;
end $$;
create or replace function public.delete_stock_arrival(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write_arrivals() then raise exception 'NOT_ALLOWED'; end if;
  if exists (select 1 from stock_moves m join stock_arrival_items i on i.id = m.arrival_item_id where i.arrival_id = p_id) then
    raise exception 'ALREADY_SENT';
  end if;
  delete from stock_arrivals where id = p_id;
end $$;

-- ---------- Option A: arrivals saved before this already had a showroom → count them as sent there ----------
insert into public.stock_moves (arrival_item_id, qty, kind, to_branch, note, by_user, at)
select i.id, i.qty, 'showroom', a.branch_id, 'Branch chosen when it arrived', a.received_by, a.received_at
  from public.stock_arrival_items i
  join public.stock_arrivals a on a.id = i.arrival_id
 where a.branch_id is not null
   and not exists (select 1 from public.stock_moves m where m.arrival_item_id = i.id);

-- live updates
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stock_moves') then
    alter publication supabase_realtime add table public.stock_moves;
  end if;
exception when undefined_object then null;
end $$;
