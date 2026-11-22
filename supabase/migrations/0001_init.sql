-- =====================================================================
-- Rital Orders: database, security and order-lock functions
-- Run once in Supabase: Dashboard -> SQL Editor -> paste -> Run
-- =====================================================================

-- ---------- types ----------
create type public.app_role as enum ('owner', 'worker');
create type public.order_status as enum ('pending', 'in_stock', 'delivered');

-- ---------- branches ----------
create table public.branches (
  id          text primary key,
  name        text not null,          -- shown in the app
  brand       text not null,          -- shown on the PDF header
  short       text not null unique,   -- order number prefix
  phone       text,                   -- who workers call about this branch
  sort        int  not null default 0
);

insert into public.branches (id, name, brand, short, phone, sort) values
  ('rital-aramoun', 'Rital Aramoun', 'Rital Furniture', 'RA', '+961 71 392 086', 1),
  ('rital-damour',  'Rital Damour',  'Rital Furniture', 'RD', '+961 71 392 086', 2),
  ('zaatar-beirut', 'Zaatar Beirut', 'Zaatar',          'ZB', null,              3);

-- ---------- people ----------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null,
  username    text unique,                 -- workers log in with this + PIN
  role        public.app_role not null default 'worker',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------- orders (NO prices, NO client phone: workers can read these) ----------
create table public.orders (
  id            uuid primary key default gen_random_uuid(),
  order_no      text unique,               -- RA-0001, set by trigger
  branch_id     text not null references public.branches (id),
  client_name   text not null,
  title         text not null,             -- short description, e.g. "Perla salon + coffee table"
  notes         text,                      -- notes the stock team should see
  delivery_date date,
  status        public.order_status not null default 'pending',
  taken_by      uuid references public.profiles (id),
  taken_at      timestamptz,
  received_at   timestamptz,
  delivered_at  timestamptz,
  created_by    uuid references public.profiles (id) default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index orders_branch_idx on public.orders (branch_id, created_at desc);
create index orders_status_idx on public.orders (status, taken_by);

create table public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders (id) on delete cascade,
  position      int  not null default 0,
  name          text not null,
  code          text,
  color         text,                      -- custom color / fabric
  dimensions    text,                      -- custom dimensions
  custom_notes  text,                      -- any special edit the client asked for
  qty           int  not null default 1 check (qty > 0),
  photos        text[] not null default '{}'   -- storage paths in bucket order-photos
);
create index order_items_order_idx on public.order_items (order_id, position);

-- ---------- owner-only: money + client contact ----------
create table public.order_private (
  order_id        uuid primary key references public.orders (id) on delete cascade,
  client_phone    text,
  client_address  text,
  owner_notes     text,
  item_prices     jsonb not null default '{}'::jsonb,   -- { "<item id>": unit price }
  discount        numeric(12,2) not null default 0,
  delivery_fee    numeric(12,2) not null default 0,
  deposit         numeric(12,2) not null default 0,
  payment_method  text,
  currency        text not null default 'USD'
);

-- ---------- history (who did what, when) ----------
create table public.order_events (
  id        bigint generated always as identity primary key,
  order_id  uuid not null references public.orders (id) on delete cascade,
  kind      text not null,     -- created | taken | released | in_stock | delivered | pending | edited
  by_user   uuid references public.profiles (id),
  at        timestamptz not null default now()
);
create index order_events_order_idx on public.order_events (order_id, at);

-- ---------- per-branch counters for order numbers ----------
create table public.order_counters (
  branch_id  text primary key references public.branches (id),
  last       int not null default 0
);

-- =====================================================================
-- helpers
-- =====================================================================
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'owner' and active);
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active);
$$;

-- order number: RA-0001, RD-0001, ZB-0001 (each branch counts on its own)
create or replace function public.assign_order_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; s text;
begin
  insert into order_counters (branch_id, last) values (new.branch_id, 1)
  on conflict (branch_id) do update set last = order_counters.last + 1
  returning last into n;
  select short into s from branches where id = new.branch_id;
  new.order_no := s || '-' || lpad(n::text, 4, '0');
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end $$;
create trigger orders_assign_no before insert on public.orders
  for each row execute function public.assign_order_no();

-- history + updated_at, written automatically for every change
create or replace function public.orders_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger orders_touch before update on public.orders
  for each row execute function public.orders_touch();

create or replace function public.orders_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into order_events (order_id, kind, by_user) values (new.id, 'created', auth.uid());
    return new;
  end if;
  if new.taken_by is distinct from old.taken_by then
    insert into order_events (order_id, kind, by_user)
    values (new.id, case when new.taken_by is null then 'released' else 'taken' end, auth.uid());
  end if;
  if new.status is distinct from old.status then
    insert into order_events (order_id, kind, by_user) values (new.id, new.status::text, auth.uid());
  end if;
  if (new.client_name, new.title, new.notes, new.delivery_date)
     is distinct from (old.client_name, old.title, old.notes, old.delivery_date) then
    insert into order_events (order_id, kind, by_user) values (new.id, 'edited', auth.uid());
  end if;
  return new;
end $$;
create trigger orders_log after insert or update on public.orders
  for each row execute function public.orders_log();

-- =====================================================================
-- worker actions (the lock lives here)
-- =====================================================================

-- Take an order. Only succeeds if nobody has it yet: two workers tapping at
-- the same moment -> exactly one wins, the other gets "ALREADY_TAKEN:<name>".
create or replace function public.take_order(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders; who text;
begin
  if not is_staff() then raise exception 'NOT_ALLOWED'; end if;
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

-- The factory delivered it to the stock.
create or replace function public.mark_received(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders;
begin
  if not is_staff() then raise exception 'NOT_ALLOWED'; end if;
  update orders set status = 'in_stock', received_at = now()
   where id = p_order and taken_by = auth.uid() and status = 'pending'
  returning * into r;
  if r.id is null then raise exception 'NOT_YOURS_OR_WRONG_STEP'; end if;
  return r;
end $$;

-- Packaged and handed to the truck: finished.
create or replace function public.mark_delivered(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare r orders;
begin
  if not is_staff() then raise exception 'NOT_ALLOWED'; end if;
  update orders set status = 'delivered', delivered_at = now()
   where id = p_order and taken_by = auth.uid() and status = 'in_stock'
  returning * into r;
  if r.id is null then raise exception 'NOT_YOURS_OR_WRONG_STEP'; end if;
  return r;
end $$;

revoke execute on function public.take_order(uuid), public.mark_received(uuid), public.mark_delivered(uuid) from public, anon;
grant  execute on function public.take_order(uuid), public.mark_received(uuid), public.mark_delivered(uuid) to authenticated;

-- =====================================================================
-- row level security
-- =====================================================================
alter table public.branches       enable row level security;
alter table public.profiles       enable row level security;
alter table public.orders         enable row level security;
alter table public.order_items    enable row level security;
alter table public.order_private  enable row level security;
alter table public.order_events   enable row level security;
alter table public.order_counters enable row level security;

-- everyone logged in (and active) can read branches, names, orders, items, history
create policy "staff read branches" on public.branches      for select to authenticated using (public.is_staff());
create policy "owner edit branches" on public.branches      for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "staff read profiles" on public.profiles      for select to authenticated using (public.is_staff() or id = auth.uid());
create policy "staff read orders"   on public.orders        for select to authenticated using (public.is_staff());
create policy "staff read items"    on public.order_items   for select to authenticated using (public.is_staff());
create policy "staff read events"   on public.order_events  for select to authenticated using (public.is_staff());

-- only the owner writes orders and items (workers change status through the functions above)
create policy "owner insert orders" on public.orders      for insert to authenticated with check (public.is_owner());
create policy "owner update orders" on public.orders      for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner delete orders" on public.orders      for delete to authenticated using (public.is_owner());
create policy "owner write items"   on public.order_items for all    to authenticated using (public.is_owner()) with check (public.is_owner());

-- prices + client phone/address: owner only, workers get nothing (not even through the API)
create policy "owner only private"  on public.order_private for all to authenticated using (public.is_owner()) with check (public.is_owner());
-- order_counters: no policies = nobody reads it directly (the trigger uses security definer)

-- =====================================================================
-- live updates
-- =====================================================================
alter publication supabase_realtime add table public.orders;

-- =====================================================================
-- photos: private bucket, owner uploads, staff views (signed URLs)
-- =====================================================================
insert into storage.buckets (id, name, public) values ('order-photos', 'order-photos', false)
on conflict (id) do nothing;

create policy "staff view order photos"  on storage.objects for select to authenticated
  using (bucket_id = 'order-photos' and public.is_staff());
create policy "owner upload order photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'order-photos' and public.is_owner());
create policy "owner update order photos" on storage.objects for update to authenticated
  using (bucket_id = 'order-photos' and public.is_owner());
create policy "owner delete order photos" on storage.objects for delete to authenticated
  using (bucket_id = 'order-photos' and public.is_owner());
