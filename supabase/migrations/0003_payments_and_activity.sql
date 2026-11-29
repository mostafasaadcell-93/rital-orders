-- =====================================================================
-- 0003: payment tracking + live in-app activity
-- Run once after 0001 (Dashboard -> SQL Editor -> paste -> Run). Safe to re-run.
-- =====================================================================

-- ---------- payments after the deposit (owner only) ----------
create table if not exists public.order_payments (
  id        bigint generated always as identity primary key,
  order_id  uuid not null references public.orders (id) on delete cascade,
  amount    numeric(12,2) not null check (amount > 0),
  method    text,
  note      text,
  paid_at   timestamptz not null default now(),
  by_user   uuid references public.profiles (id) default auth.uid()
);
create index if not exists order_payments_order_idx on public.order_payments (order_id, paid_at);

alter table public.order_payments enable row level security;
drop policy if exists "owner only payments" on public.order_payments;
create policy "owner only payments" on public.order_payments
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- ---------- who had the order before (so a worker is told when the owner takes it from him) ----------
alter table public.order_events add column if not exists prev_taker uuid;

create or replace function public.orders_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into order_events (order_id, kind, by_user) values (new.id, 'created', auth.uid());
    return new;
  end if;
  if new.taken_by is distinct from old.taken_by then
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

-- ---------- live activity: the app hears every new event instantly ----------
do $$ begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_events'
  ) then
    alter publication supabase_realtime add table public.order_events;
  end if;
end $$;
