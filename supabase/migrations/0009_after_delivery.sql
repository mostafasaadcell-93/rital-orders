-- =====================================================================
-- 0009: after delivery + notes to the owner
--   * a product broken on the way: the worker can switch it OFF even after delivery
--     -> the order goes back to "Pending" (the app asks him what happened first)
--   * "Undo delivery" (truck came back, client refused...): Delivered -> In Stock, with a reason
--   * notes to the owner on any order (never on the client PDF)
-- Run once after 0008 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

-- ---------- switch a product ON / OFF (now also OFF after delivery) ----------
create or replace function public.set_item_received(p_item uuid, p_on boolean) returns public.orders
language plpgsql security definer set search_path = public as $$
declare it order_items; o orders; total int; got int;
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  select * into it from order_items where id = p_item;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into o from orders where id = it.order_id for update;
  -- delivered: only switching OFF is allowed (something broke) and it re-opens the order
  if o.status = 'delivered' and p_on then raise exception 'ALREADY_DELIVERED'; end if;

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
      taken_by     = coalesce(taken_by, auth.uid()),
      taken_at     = coalesce(taken_at, now()),
      status       = case when total > 0 and got = total then
                       (case when o.status = 'delivered' then 'delivered' else 'in_stock' end)::order_status
                     else 'pending'::order_status end,
      received_at  = case when total > 0 and got = total then coalesce(received_at, now()) end,
      delivered_at = case when total > 0 and got = total then delivered_at end
    where id = o.id
    returning * into o;
  perform set_config('rital.quiet_take', 'off', true);
  return o;
end $$;

-- ---------- undo a delivery (with the reason) ----------
create or replace function public.undo_delivery(p_order uuid, p_msg text) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders; msg text := nullif(trim(coalesce(p_msg, '')), '');
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  if msg is null then raise exception 'EMPTY_MESSAGE'; end if;
  perform set_config('rital.quiet_take', 'on', true);
  update orders set status = 'in_stock', delivered_at = null where id = p_order and status = 'delivered'
  returning * into r;
  perform set_config('rital.quiet_take', 'off', true);
  if r.id is null then raise exception 'NOT_YOURS_OR_WRONG_STEP'; end if;
  insert into order_events (order_id, kind, by_user, note) values (p_order, 'delivery_undone', auth.uid(), left(msg, 1000));
  return r;
end $$;

-- ---------- a note to the owner about the whole order ----------
create or replace function public.add_order_note(p_order uuid, p_msg text) returns void
language plpgsql security definer set search_path = public as $$
declare msg text := nullif(trim(coalesce(p_msg, '')), '');
begin
  if not exists (select 1 from orders where id = p_order) then raise exception 'NOT_FOUND'; end if;
  if not (is_worker() or can_manage_branch(order_branch(p_order))) then raise exception 'NOT_ALLOWED'; end if;
  if msg is null then raise exception 'EMPTY_MESSAGE'; end if;
  insert into order_events (order_id, kind, by_user, note) values (p_order, 'note', auth.uid(), left(msg, 2000));
  update orders set updated_at = now() where id = p_order;   -- lists refresh live
end $$;

revoke execute on function public.undo_delivery(uuid, text), public.add_order_note(uuid, text) from public, anon;
grant execute on function public.undo_delivery(uuid, text), public.add_order_note(uuid, text) to authenticated;
