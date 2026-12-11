-- =====================================================================
-- 0016: employees and editing
--   * an employee edits ONLY the orders he created (never another employee's / the owner's)
--   * money (prices, discount, delivery, deposit, payment method, payments) is locked right after creating
--   * everything else (client, products, photos, dates, notes, status) is open 30 minutes after creating
--   * after that: "Ask for access" -> the owner or the supervisor gives it -> everything open for 30 minutes
--   * choosing the driver, factory PDFs, notes to the owner stay free (they are not edits)
-- Checked by the database itself, so no app trick can get around it.
-- Run once after 0015 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

create or replace function public.is_employee() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_branch() is not null;
$$;

-- ---------- access requests ----------
create table if not exists public.edit_access (
  id            bigserial primary key,
  order_id      uuid not null references public.orders (id) on delete cascade,
  requested_by  uuid not null references public.profiles (id) default auth.uid(),
  requested_at  timestamptz not null default now(),
  status        text not null default 'pending' check (status in ('pending', 'granted', 'refused')),
  decided_by    uuid references public.profiles (id),
  decided_at    timestamptz,
  until         timestamptz
);
create unique index if not exists edit_access_one_pending on public.edit_access (order_id) where status = 'pending';
create index if not exists edit_access_order_idx on public.edit_access (order_id, requested_by);

alter table public.edit_access enable row level security;
drop policy if exists "owner and asker read access" on public.edit_access;
create policy "owner and asker read access" on public.edit_access for select to authenticated
  using (public.is_owner() or requested_by = auth.uid());
-- no direct writes: only the functions below

-- what this person may change on this order: 'all' | 'details' | 'none'
create or replace function public.edit_level(p_order uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare o record;
begin
  if coalesce(is_owner(), false) then return 'all'; end if;
  if not coalesce(is_employee(), false) then return 'none'; end if;
  select created_by, created_at, branch_id into o from orders where id = p_order;
  if not found or o.created_by is distinct from auth.uid() or o.branch_id is distinct from my_branch() then return 'none'; end if;
  if exists (select 1 from edit_access where order_id = p_order and requested_by = auth.uid()
             and status = 'granted' and until > now()) then return 'all'; end if;
  if now() - o.created_at < interval '30 minutes' then return 'details'; end if;
  return 'none';
end $$;

-- everything the app needs to draw the lock card
create or replace function public.edit_state(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o record; g record; p record; r record;
begin
  select o2.created_by, o2.created_at, pr.full_name as creator into o
    from orders o2 left join profiles pr on pr.id = o2.created_by where o2.id = p_order;
  if not found then raise exception 'NOT_FOUND'; end if;
  select until, d.full_name as by_name into g from edit_access a left join profiles d on d.id = a.decided_by
   where a.order_id = p_order and a.requested_by = auth.uid() and a.status = 'granted' and a.until > now()
   order by a.until desc limit 1;
  select id, requested_at into p from edit_access where order_id = p_order and requested_by = auth.uid() and status = 'pending';
  select decided_at into r from edit_access where order_id = p_order and requested_by = auth.uid() and status = 'refused'
   order by decided_at desc limit 1;
  return jsonb_build_object(
    'level', edit_level(p_order),
    'mine', o.created_by = auth.uid(),
    'creator', o.creator,
    'details_until', o.created_at + interval '30 minutes',
    'grant_until', g.until,
    'granted_by', g.by_name,
    'pending_at', p.requested_at,
    'refused_at', r.decided_at,
    'now', now());
end $$;

create or replace function public.request_edit_access(p_order uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare o record; rid bigint;
begin
  if not coalesce(is_employee(), false) then raise exception 'NOT_ALLOWED'; end if;
  select created_by, branch_id into o from orders where id = p_order;
  if not found then raise exception 'NOT_FOUND'; end if;
  if o.created_by is distinct from auth.uid() or o.branch_id is distinct from my_branch() then raise exception 'NOT_YOUR_ORDER'; end if;
  select id into rid from edit_access where order_id = p_order and status = 'pending';
  if rid is not null then return rid; end if;   -- already asked: nothing new
  insert into edit_access (order_id, requested_by) values (p_order, auth.uid()) returning id into rid;
  return rid;
end $$;

-- the owner / supervisor answers. Giving = everything open for 30 minutes.
create or replace function public.decide_edit_access(p_id bigint, p_give boolean) returns text
language plpgsql security definer set search_path = public as $$
declare st text;
begin
  if not coalesce(is_owner(), false) then raise exception 'NOT_ALLOWED'; end if;
  update edit_access
     set status = case when p_give then 'granted' else 'refused' end,
         decided_by = auth.uid(), decided_at = now(),
         until = case when p_give then now() + interval '30 minutes' end
   where id = p_id and status = 'pending'
  returning status into st;
  return coalesce(st, 'already_answered');   -- the other one (owner / supervisor) answered first
end $$;

revoke execute on function public.edit_level(uuid), public.edit_state(uuid), public.request_edit_access(uuid),
  public.decide_edit_access(bigint, boolean), public.is_employee() from public, anon;
grant execute on function public.edit_level(uuid), public.edit_state(uuid), public.request_edit_access(uuid),
  public.decide_edit_access(bigint, boolean), public.is_employee() to authenticated;

-- ---------- the guards (only employees are checked; owner, supervisor, worker functions pass) ----------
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
  if (new.client_name, new.title, new.notes, new.delivery_date, new.branch_id, new.status)
     is distinct from (old.client_name, old.title, old.notes, old.delivery_date, old.branch_id, old.status)
     and edit_level(old.id) = 'none' then
    raise exception 'EDIT_LOCKED';
  end if;
  return new;
end $$;
drop trigger if exists zz_guard_employee on public.orders;
create trigger zz_guard_employee before insert or update on public.orders
  for each row execute function public.guard_employee_order();

create or replace function public.guard_employee_items() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(is_owner(), false) or not coalesce(is_employee(), false) then return coalesce(new, old); end if;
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
drop trigger if exists zz_guard_employee on public.order_items;
create trigger zz_guard_employee before insert or update or delete on public.order_items
  for each row execute function public.guard_employee_items();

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
    (new.discount, new.delivery_fee, new.deposit, new.payment_method, new.currency)
      is distinct from (old.discount, old.delivery_fee, old.deposit, old.payment_method, old.currency)
    -- a price changed, or a new product got a price
    or exists (select 1 from jsonb_each_text(new.item_prices) n
               where coalesce(nullif(n.value, '')::numeric, 0) <> coalesce(nullif(old.item_prices ->> n.key, '')::numeric, 0))
    -- a price was dropped while the product is still there
    or exists (select 1 from jsonb_each_text(old.item_prices) o
               where not (new.item_prices ? o.key) and coalesce(nullif(o.value, '')::numeric, 0) <> 0
                 and exists (select 1 from order_items where id::text = o.key));
  if money_changed and lvl <> 'all' then raise exception 'MONEY_LOCKED'; end if;
  if (new.client_phone, new.client_address, new.owner_notes) is distinct from (old.client_phone, old.client_address, old.owner_notes)
     and lvl = 'none' then
    raise exception 'EDIT_LOCKED';
  end if;
  return new;
end $$;
drop trigger if exists zz_guard_employee on public.order_private;
create trigger zz_guard_employee before insert or update or delete on public.order_private
  for each row execute function public.guard_employee_private();

-- payments are money: only with access
create or replace function public.guard_employee_payments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(is_owner(), false) or not coalesce(is_employee(), false) then return coalesce(new, old); end if;
  if edit_level(coalesce(new.order_id, old.order_id)) <> 'all' then raise exception 'MONEY_LOCKED'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists zz_guard_employee on public.order_payments;
create trigger zz_guard_employee before insert or update or delete on public.order_payments
  for each row execute function public.guard_employee_payments();

-- live: requests reach the owner, answers reach the employee
do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'edit_access') then
    alter publication supabase_realtime add table public.edit_access;
  end if;
end $$;
