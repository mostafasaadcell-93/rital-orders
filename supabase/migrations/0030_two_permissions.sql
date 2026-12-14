-- =====================================================================
-- 0030: two separate permissions for employees
--   ✏️ "Permission to edit order"  -> client, products, photos, dates, notes open 30 minutes (prices stay locked)
--   💰 "Permission to edit price"  -> total, discount, delivery, deposit, payment, payments open 30 minutes
--                                     (details stay locked)
--   The first 30 minutes after creating an order still open the details (as before).
--   RECORDING a payment (2nd, 3rd...) needs no permission: any employee of the order's branch can do it.
--   Requests made before this (kind 'all') keep opening everything.
--   edit_level now answers: 'all' | 'details' | 'money' | 'none'.
-- Safe to re-run.
-- =====================================================================
alter table public.edit_access add column if not exists kind text not null default 'all'
  check (kind in ('all', 'order', 'price'));

-- one waiting request per order AND per kind (an employee can wait for both at once)
drop index if exists public.edit_access_one_pending;
create unique index if not exists edit_access_one_pending_kind on public.edit_access (order_id, kind) where status = 'pending';

create or replace function public.edit_level(p_order uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare o record; can_details boolean; can_money boolean;
begin
  if coalesce(is_owner(), false) then return 'all'; end if;
  if not coalesce(is_employee(), false) then return 'none'; end if;
  select created_by, created_at, branch_id into o from orders where id = p_order;
  if not found or o.created_by is distinct from auth.uid() or o.branch_id is distinct from my_branch() then return 'none'; end if;
  can_details := now() - o.created_at < interval '30 minutes'
    or exists (select 1 from edit_access where order_id = p_order and requested_by = auth.uid()
               and status = 'granted' and until > now() and kind in ('all', 'order'));
  can_money := exists (select 1 from edit_access where order_id = p_order and requested_by = auth.uid()
                       and status = 'granted' and until > now() and kind in ('all', 'price'));
  return case when can_details and can_money then 'all'
              when can_details then 'details'
              when can_money then 'money'
              else 'none' end;
end $$;

-- everything the app needs to draw the lock card, per permission
create or replace function public.edit_state(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o record; go record; gp record; po record; pp record; ro record; rp record;
begin
  select o2.created_by, o2.created_at, pr.full_name as creator into o
    from orders o2 left join profiles pr on pr.id = o2.created_by where o2.id = p_order;
  if not found then raise exception 'NOT_FOUND'; end if;
  -- ✏️ order access given (an old "everything" access counts too)
  select until, d.full_name as by_name into go from edit_access a left join profiles d on d.id = a.decided_by
   where a.order_id = p_order and a.requested_by = auth.uid() and a.status = 'granted' and a.until > now() and a.kind in ('all', 'order')
   order by a.until desc limit 1;
  -- 💰 price access given
  select until, d.full_name as by_name into gp from edit_access a left join profiles d on d.id = a.decided_by
   where a.order_id = p_order and a.requested_by = auth.uid() and a.status = 'granted' and a.until > now() and a.kind in ('all', 'price')
   order by a.until desc limit 1;
  select requested_at into po from edit_access where order_id = p_order and requested_by = auth.uid() and status = 'pending' and kind in ('all', 'order') limit 1;
  select requested_at into pp from edit_access where order_id = p_order and requested_by = auth.uid() and status = 'pending' and kind in ('all', 'price') limit 1;
  select decided_at into ro from edit_access where order_id = p_order and requested_by = auth.uid() and status = 'refused' and kind in ('all', 'order')
   order by decided_at desc limit 1;
  select decided_at into rp from edit_access where order_id = p_order and requested_by = auth.uid() and status = 'refused' and kind in ('all', 'price')
   order by decided_at desc limit 1;
  return jsonb_build_object(
    'level', edit_level(p_order),
    'mine', o.created_by = auth.uid(),
    'creator', o.creator,
    'details_until', o.created_at + interval '30 minutes',
    'order_until', go.until, 'order_by', go.by_name, 'order_pending_at', po.requested_at, 'order_refused_at', ro.decided_at,
    'price_until', gp.until, 'price_by', gp.by_name, 'price_pending_at', pp.requested_at, 'price_refused_at', rp.decided_at,
    -- kept for app versions before 0030
    'grant_until', least(go.until, gp.until), 'granted_by', coalesce(gp.by_name, go.by_name),
    'pending_at', coalesce(po.requested_at, pp.requested_at), 'refused_at', coalesce(ro.decided_at, rp.decided_at),
    'now', now());
end $$;

-- the employee asks for one permission: 'order' or 'price' ('all' = app versions before 0030)
drop function if exists public.request_edit_access(uuid);
create or replace function public.request_edit_access(p_order uuid, p_kind text default 'all') returns bigint
language plpgsql security definer set search_path = public as $$
declare o record; rid bigint;
begin
  if not coalesce(is_employee(), false) then raise exception 'NOT_ALLOWED'; end if;
  if p_kind not in ('all', 'order', 'price') then raise exception 'NOT_ALLOWED'; end if;
  select created_by, branch_id into o from orders where id = p_order;
  if not found then raise exception 'NOT_FOUND'; end if;
  if o.created_by is distinct from auth.uid() or o.branch_id is distinct from my_branch() then raise exception 'NOT_YOUR_ORDER'; end if;
  select id into rid from edit_access where order_id = p_order and status = 'pending' and kind = p_kind;
  if rid is not null then return rid; end if;   -- already asked: nothing new
  insert into edit_access (order_id, requested_by, kind) values (p_order, auth.uid(), p_kind) returning id into rid;
  return rid;
end $$;
revoke execute on function public.request_edit_access(uuid, text) from public, anon;
grant execute on function public.request_edit_access(uuid, text) to authenticated;

-- ---------- the guards: details need ✏️, money needs 💰 ----------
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
     and edit_level(old.id) not in ('all', 'details') then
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
    if edit_level(old.order_id) not in ('all', 'details') then raise exception 'EDIT_LOCKED'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if edit_level(new.order_id) not in ('all', 'details') then raise exception 'EDIT_LOCKED'; end if;
    return new;
  end if;
  if (new.order_id, new.name, new.code, new.color, new.dimensions, new.custom_notes, new.qty, new.factory_id, new.photos, new.position)
     is distinct from (old.order_id, old.name, old.code, old.color, old.dimensions, old.custom_notes, old.qty, old.factory_id, old.photos, old.position)
     and edit_level(old.order_id) not in ('all', 'details') then
    raise exception 'EDIT_LOCKED';
  end if;
  return new;
end $$;

create or replace function public.guard_employee_private() returns trigger
language plpgsql security definer set search_path = public as $$
declare lvl text; money_changed boolean;
begin
  if coalesce(is_owner(), false) or not coalesce(is_employee(), false) then return coalesce(new, old); end if;
  lvl := edit_level(coalesce(new.order_id, old.order_id));
  if tg_op = 'DELETE' then
    if lvl <> 'all' then raise exception 'MONEY_LOCKED'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then          -- creating the order (or the first half of an "upsert")
    if lvl = 'none' then raise exception 'EDIT_LOCKED'; end if;
    return new;
  end if;
  money_changed :=
    (new.total, new.discount, new.delivery_fee, new.deposit, new.payment_method, new.currency)
      is distinct from (old.total, old.discount, old.delivery_fee, old.deposit, old.payment_method, old.currency)
    or exists (select 1 from jsonb_each_text(new.item_prices) n
               where coalesce(nullif(n.value, '')::numeric, 0) <> coalesce(nullif(old.item_prices ->> n.key, '')::numeric, 0))
    or exists (select 1 from jsonb_each_text(old.item_prices) o
               where not (new.item_prices ? o.key) and coalesce(nullif(o.value, '')::numeric, 0) <> 0
                 and exists (select 1 from order_items where id::text = o.key));
  if money_changed and lvl not in ('all', 'money') then raise exception 'MONEY_LOCKED'; end if;
  if (new.client_phone, new.client_address, new.owner_notes) is distinct from (old.client_phone, old.client_address, old.owner_notes)
     and lvl not in ('all', 'details') then
    raise exception 'EDIT_LOCKED';
  end if;
  return new;
end $$;

-- payments: RECORDING a new payment (2nd, 3rd...) = any employee of the order's branch, no permission,
-- even on an order another employee created. Changing / removing a payment still needs 💰 on his own order.
create or replace function public.guard_employee_payments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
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

revoke execute on function public.guard_employee_order(), public.guard_employee_items(),
  public.guard_employee_private(), public.guard_employee_payments() from public, anon, authenticated;
