-- =====================================================================
-- 0032: ➡️ Send out → 🖼️ another gallery
--   * Two more places stock can go: Gallery Taha Kassem and Gallery Asia.
--   * They are NOT Rital branches: they only appear in "Send out" (owner / supervisor / worker).
--   * Kept like any send-out (who / when, can be undone). p_branch carries the gallery key.
-- Safe to re-run.
-- =====================================================================

alter table public.stock_moves alter column to_branch drop not null;
alter table public.stock_moves add column if not exists to_place text;
alter table public.stock_moves drop constraint if exists stock_moves_kind_check;
alter table public.stock_moves add constraint stock_moves_kind_check check (kind in ('showroom', 'client', 'gallery'));
alter table public.stock_moves drop constraint if exists stock_moves_place_check;
alter table public.stock_moves add constraint stock_moves_place_check check (
  (kind = 'gallery' and to_place in ('taha_kassem', 'asia') and to_branch is null)
  or (kind <> 'gallery' and to_place is null and to_branch is not null));
create index if not exists stock_moves_place_idx on public.stock_moves (to_place, at desc) where to_place is not null;

-- p_kind 'gallery': p_branch = 'taha_kassem' | 'asia'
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

  -- 🖼️ another gallery (not a Rital branch): owner / supervisor / worker only
  if p_kind = 'gallery' then
    if not coalesce(is_owner() or is_worker(), false) then raise exception 'NOT_ALLOWED'; end if;
    if p_branch is null or p_branch not in ('taha_kassem', 'asia') then raise exception 'CHOOSE_GALLERY'; end if;
    insert into stock_moves (arrival_item_id, qty, kind, to_place, note)
    values (p_item, p_qty, 'gallery', p_branch, nullif(trim(coalesce(p_note, '')), '')) returning id into mid;
    return mid;
  end if;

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

revoke execute on function public.send_stock(uuid, int, text, text, uuid, uuid, boolean, text) from public, anon;
grant execute on function public.send_stock(uuid, int, text, text, uuid, uuid, boolean, text) to authenticated;
