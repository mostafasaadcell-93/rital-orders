-- =====================================================================
-- 0006: FACTORIES + factory PDF history
-- Owner + employees send chosen products of an order to a factory (PDF without prices).
-- Every send is remembered per factory. Workers never see this.
-- Run once after 0005 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

create table if not exists public.factories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  phone       text,
  sort        int  not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

insert into public.factories (name, sort) values ('Assaf Factory', 1), ('Kassem Factory', 2)
on conflict (name) do nothing;

create table if not exists public.factory_sends (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders (id) on delete cascade,
  factory_id  uuid not null references public.factories (id) on delete cascade,
  item_ids    uuid[] not null check (cardinality(item_ids) > 0),
  created_by  uuid references public.profiles (id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists factory_sends_factory_idx on public.factory_sends (factory_id, created_at desc);
create index if not exists factory_sends_order_idx   on public.factory_sends (order_id, created_at);

-- owner or an active employee
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner() or public.my_branch() is not null;
$$;
revoke execute on function public.is_manager() from anon;

alter table public.factories     enable row level security;
alter table public.factory_sends enable row level security;

drop policy if exists "managers read factories" on public.factories;
drop policy if exists "owner writes factories"  on public.factories;
create policy "managers read factories" on public.factories for select to authenticated using (public.is_manager());
create policy "owner writes factories"  on public.factories for all    to authenticated using (public.is_owner()) with check (public.is_owner());

-- each send belongs to an order: owner sees all, an employee only his branch's
drop policy if exists "read factory sends"   on public.factory_sends;
drop policy if exists "add factory sends"    on public.factory_sends;
drop policy if exists "delete factory sends" on public.factory_sends;
create policy "read factory sends"   on public.factory_sends for select to authenticated using (public.can_manage_branch(public.order_branch(order_id)));
create policy "add factory sends"    on public.factory_sends for insert to authenticated with check (public.can_manage_branch(public.order_branch(order_id)));
create policy "delete factory sends" on public.factory_sends for delete to authenticated using (public.can_manage_branch(public.order_branch(order_id)));
