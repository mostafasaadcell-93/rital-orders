-- =====================================================================
-- 0005: EMPLOYEES — like the owner, but locked to ONE branch
--   Owner    : all branches, everything (only one who can delete orders / manage team)
--   Employee : only his branch: create/edit orders, prices, payments, PDFs,
--              change status + free an order from a worker. Cannot delete, cannot see other branches.
--   Worker   : all branches, no prices; takes / receives / delivers.
-- Run once after 0001-0003 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

alter type public.app_role add value if not exists 'employee';
alter table public.profiles add column if not exists branch_id text references public.branches (id);

-- ---------- who is who ----------
-- (role compared as text so this file also runs in one go right after adding the new enum value)
create or replace function public.is_worker() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role::text = 'worker' and active);
$$;

-- the branch an active employee belongs to (null for everyone else)
create or replace function public.my_branch() returns text
language sql stable security definer set search_path = public as $$
  select branch_id from profiles where id = auth.uid() and role::text = 'employee' and active;
$$;

-- may manage (write) this branch: owner, or the employee of that branch
create or replace function public.can_manage_branch(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner() or (b is not null and b = public.my_branch());
$$;

-- may see this branch's orders: owner, workers (all branches), or the employee of that branch
create or replace function public.can_read_branch(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner() or public.is_worker() or (b is not null and b = public.my_branch());
$$;

create or replace function public.order_branch(o uuid) returns text
language sql stable security definer set search_path = public as $$
  select branch_id from orders where id = o;
$$;

-- photos are stored as "<order id>/<file>.jpg"
create or replace function public.photo_order(path text) returns uuid
language plpgsql immutable as $$
begin
  return split_part(path, '/', 1)::uuid;
exception when others then
  return null;
end $$;

-- ---------- orders ----------
drop policy if exists "staff read orders"   on public.orders;
drop policy if exists "owner insert orders" on public.orders;
drop policy if exists "owner update orders" on public.orders;
drop policy if exists "read orders"         on public.orders;
drop policy if exists "insert orders"       on public.orders;
drop policy if exists "update orders"       on public.orders;
create policy "read orders"   on public.orders for select to authenticated using (public.can_read_branch(branch_id));
create policy "insert orders" on public.orders for insert to authenticated with check (public.can_manage_branch(branch_id));
-- "with check" also stops an employee from moving an order to another branch
create policy "update orders" on public.orders for update to authenticated
  using (public.can_manage_branch(branch_id)) with check (public.can_manage_branch(branch_id));
-- delete stays owner-only ("owner delete orders" from 0001)

-- ---------- items ----------
drop policy if exists "staff read items"  on public.order_items;
drop policy if exists "owner write items" on public.order_items;
drop policy if exists "read items"        on public.order_items;
drop policy if exists "write items"       on public.order_items;
create policy "read items"  on public.order_items for select to authenticated using (public.can_read_branch(public.order_branch(order_id)));
create policy "write items" on public.order_items for all to authenticated
  using (public.can_manage_branch(public.order_branch(order_id))) with check (public.can_manage_branch(public.order_branch(order_id)));

-- ---------- history ----------
drop policy if exists "staff read events" on public.order_events;
drop policy if exists "read events"       on public.order_events;
create policy "read events" on public.order_events for select to authenticated using (public.can_read_branch(public.order_branch(order_id)));

-- ---------- prices, client contact, payments: owner + that branch's employees (never workers) ----------
drop policy if exists "owner only private" on public.order_private;
drop policy if exists "manage private"     on public.order_private;
create policy "manage private" on public.order_private for all to authenticated
  using (public.can_manage_branch(public.order_branch(order_id))) with check (public.can_manage_branch(public.order_branch(order_id)));

drop policy if exists "owner only payments" on public.order_payments;
drop policy if exists "manage payments"     on public.order_payments;
create policy "manage payments" on public.order_payments for all to authenticated
  using (public.can_manage_branch(public.order_branch(order_id))) with check (public.can_manage_branch(public.order_branch(order_id)));

-- ---------- photos ----------
drop policy if exists "staff view order photos"   on storage.objects;
drop policy if exists "owner upload order photos" on storage.objects;
drop policy if exists "owner update order photos" on storage.objects;
drop policy if exists "owner delete order photos" on storage.objects;
drop policy if exists "view order photos"   on storage.objects;
drop policy if exists "upload order photos" on storage.objects;
drop policy if exists "update order photos" on storage.objects;
drop policy if exists "delete order photos" on storage.objects;
create policy "view order photos" on storage.objects for select to authenticated
  using (bucket_id = 'order-photos' and public.can_read_branch(public.order_branch(public.photo_order(name))));
-- uploads happen before the order row exists (offline save), so: owner anywhere, employees too;
-- an employee can only attach them to an order of his own branch (items/orders rules above)
create policy "upload order photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'order-photos' and (public.is_owner() or public.my_branch() is not null));
create policy "update order photos" on storage.objects for update to authenticated
  using (bucket_id = 'order-photos' and public.can_manage_branch(public.order_branch(public.photo_order(name))));
create policy "delete order photos" on storage.objects for delete to authenticated
  using (bucket_id = 'order-photos' and public.can_manage_branch(public.order_branch(public.photo_order(name))));

-- ---------- only WORKERS take / receive / deliver ----------
create or replace function public.take_order(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders; who text;
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  update orders set taken_by = auth.uid(), taken_at = now()
   where id = p_order and taken_by is null and status <> 'delivered'
  returning * into r;
  if r.id is null then
    select p.full_name into who
      from orders o left join profiles p on p.id = o.taken_by where o.id = p_order;
    if not found then raise exception 'NOT_FOUND'; end if;
    raise exception 'ALREADY_TAKEN:%', coalesce(who, 'someone');
  end if;
  return r;
end $$;

create or replace function public.mark_received(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders;
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  update orders set status = 'in_stock', received_at = now()
   where id = p_order and taken_by = auth.uid() and status = 'pending'
  returning * into r;
  if r.id is null then raise exception 'NOT_YOURS_OR_WRONG_STEP'; end if;
  return r;
end $$;

create or replace function public.mark_delivered(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders;
begin
  if not is_worker() then raise exception 'NOT_ALLOWED'; end if;
  update orders set status = 'delivered', delivered_at = now()
   where id = p_order and taken_by = auth.uid() and status = 'in_stock'
  returning * into r;
  if r.id is null then raise exception 'NOT_YOURS_OR_WRONG_STEP'; end if;
  return r;
end $$;

revoke execute on function public.is_worker(), public.my_branch(), public.can_manage_branch(text),
  public.can_read_branch(text), public.order_branch(uuid) from anon;
