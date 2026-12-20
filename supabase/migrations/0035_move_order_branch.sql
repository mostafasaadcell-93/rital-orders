-- =====================================================================
-- 0035: 🔀 Move an order to another branch (made in the wrong branch by mistake)
--   * Owner / supervisor: move it directly.
--   * Employee of the order's branch: asks first ("🔀 Move RD-0027: Rital Damour → Zaatar Beirut");
--     when the owner or the supervisor gives it, the order moves at that moment.
--   * The order keeps its date, products, client, payments, photos and history.
--     It takes the next number of the new branch (ZB-00xx); the history keeps the old number.
-- Safe to re-run.
-- =====================================================================

alter table public.edit_access drop constraint if exists edit_access_kind_check;
alter table public.edit_access add constraint edit_access_kind_check check (kind in ('all', 'order', 'price', 'branch'));
alter table public.edit_access add column if not exists from_branch text references public.branches (id);
alter table public.edit_access add column if not exists to_branch text references public.branches (id);

-- the move itself (not callable from the app: only through the two functions below)
create or replace function public.move_order_branch_core(p_order uuid, p_to text) returns text
language plpgsql security definer set search_path = public as $$
declare o orders; n int; s text; new_no text; from_name text; to_name text;
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from branches where id = p_to) then raise exception 'CHOOSE_BRANCH'; end if;
  if o.branch_id = p_to then raise exception 'SAME_BRANCH'; end if;
  insert into order_counters (branch_id, last) values (p_to, 1)
  on conflict (branch_id) do update set last = order_counters.last + 1
  returning last into n;
  select short, name into s, to_name from branches where id = p_to;
  select name into from_name from branches where id = o.branch_id;
  new_no := s || '-' || lpad(n::text, 4, '0');
  update orders set branch_id = p_to, order_no = new_no where id = p_order;   -- created_at stays
  update stock_moves set to_branch = p_to where to_order = p_order and kind = 'client';
  insert into order_events (order_id, kind, by_user, note)
  values (p_order, 'moved', auth.uid(), from_name || ' (' || coalesce(o.order_no, '') || ') → ' || to_name || ' (' || new_no || ')');
  return new_no;
end $$;
revoke execute on function public.move_order_branch_core(uuid, text) from public, anon, authenticated;

-- 👑 owner / supervisor: move now
create or replace function public.move_order_branch(p_order uuid, p_to text) returns text
language plpgsql security definer set search_path = public as $$
declare new_no text;
begin
  if not coalesce(is_owner(), false) then raise exception 'NOT_ALLOWED'; end if;
  new_no := move_order_branch_core(p_order, p_to);
  -- a waiting request for this order is now answered
  update edit_access set status = 'granted', decided_by = auth.uid(), decided_at = now()
   where order_id = p_order and kind = 'branch' and status = 'pending';
  return new_no;
end $$;
revoke execute on function public.move_order_branch(uuid, text) from public, anon;
grant execute on function public.move_order_branch(uuid, text) to authenticated;

-- 🙋 employee: ask to move (asking again changes the branch asked for)
create or replace function public.request_branch_move(p_order uuid, p_to text) returns bigint
language plpgsql security definer set search_path = public as $$
declare o orders; rid bigint;
begin
  if not coalesce(is_employee(), false) then raise exception 'NOT_ALLOWED'; end if;
  select * into o from orders where id = p_order;
  if not found then raise exception 'NOT_FOUND'; end if;
  if o.branch_id is distinct from my_branch() then raise exception 'NOT_YOUR_BRANCH'; end if;
  if o.status = 'delivered' then raise exception 'ORDER_DELIVERED'; end if;
  if not exists (select 1 from branches where id = p_to) then raise exception 'CHOOSE_BRANCH'; end if;
  if o.branch_id = p_to then raise exception 'SAME_BRANCH'; end if;
  select id into rid from edit_access where order_id = p_order and kind = 'branch' and status = 'pending';
  if rid is not null then
    update edit_access set to_branch = p_to, from_branch = o.branch_id, requested_by = auth.uid(), requested_at = now() where id = rid;
    return rid;
  end if;
  insert into edit_access (order_id, requested_by, kind, from_branch, to_branch)
  values (p_order, auth.uid(), 'branch', o.branch_id, p_to) returning id into rid;
  return rid;
end $$;
revoke execute on function public.request_branch_move(uuid, text) from public, anon;
grant execute on function public.request_branch_move(uuid, text) to authenticated;

-- the asker sees their own waiting move (on the order screen)
create or replace function public.my_branch_move(p_order uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'status', a.status, 'to_branch', a.to_branch, 'requested_at', a.requested_at, 'decided_at', a.decided_at)
    from edit_access a
   where a.order_id = p_order and a.kind = 'branch' and a.requested_by = auth.uid()
   order by a.requested_at desc limit 1;
$$;
revoke execute on function public.my_branch_move(uuid) from public, anon;
grant execute on function public.my_branch_move(uuid) to authenticated;

-- ✓ / ✕ answers: giving a 🔀 move request moves the order right away
create or replace function public.decide_edit_access(p_id bigint, p_give boolean) returns text
language plpgsql security definer set search_path = public as $$
declare r edit_access; cur text;
begin
  if not coalesce(is_owner(), false) then raise exception 'NOT_ALLOWED'; end if;
  select * into r from edit_access where id = p_id and status = 'pending' for update;
  if not found then return 'already_answered'; end if;   -- the other one (owner / supervisor) answered first
  if p_give and r.kind = 'branch' then
    select branch_id into cur from orders where id = r.order_id;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    if cur is distinct from r.to_branch then perform move_order_branch_core(r.order_id, r.to_branch); end if;
  end if;
  update edit_access
     set status = case when p_give then 'granted' else 'refused' end,
         decided_by = auth.uid(), decided_at = now(),
         until = case when p_give and r.kind <> 'branch' then now() + interval '30 minutes' end
   where id = p_id;
  return case when p_give then 'granted' else 'refused' end;
end $$;
