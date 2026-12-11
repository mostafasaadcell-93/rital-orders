-- =====================================================================
-- 0015: private reports to the owner
--   * the WORKER reports about the DRIVER of an order (late, rude, broke something...)
--   * the ACCOUNTANT writes general reports (money that doesn't add up...)
--   -> only the owner and the supervisor read them. Never the driver, never the branches.
--      The writer sees when they were read.
--   * the worker and the accountant can see who the order's driver is (name + phone), no editing
-- Run once after 0014 (Dashboard -> SQL Editor). Safe to re-run
-- (also fine if you ran the first version of this file: it cleans it up).
-- =====================================================================

-- who drives the order: the worker and the accountant can read the drivers list (no changes)
drop policy if exists "team reads drivers" on public.drivers;
create policy "team reads drivers" on public.drivers for select to authenticated
  using (public.is_worker() or public.is_accountant());

-- first version of this file: notes for the driver on the order (everyone saw them) -> removed
drop function if exists public.add_driver_note(uuid, text);
delete from public.order_events where kind = 'for_driver';

-- the reports
create table if not exists public.staff_reports (
  id          bigserial primary key,
  by_user     uuid not null references public.profiles (id) default auth.uid(),
  body        text not null check (length(trim(body)) between 1 and 4000),
  created_at  timestamptz not null default now(),
  seen_at     timestamptz,
  seen_by     uuid references public.profiles (id)
);
alter table public.staff_reports add column if not exists driver_id uuid references public.drivers (id) on delete set null;
alter table public.staff_reports add column if not exists order_id  uuid references public.orders  (id) on delete set null;
create index if not exists staff_reports_created_idx on public.staff_reports (created_at desc);
create index if not exists staff_reports_driver_idx  on public.staff_reports (driver_id);

alter table public.staff_reports enable row level security;
drop policy if exists "owner and writer read reports" on public.staff_reports;
create policy "owner and writer read reports" on public.staff_reports for select to authenticated
  using (public.is_owner() or by_user = auth.uid());
-- no insert / update / delete for anyone: only through the functions below

drop function if exists public.send_report(text);
-- p_driver empty  -> the accountant's general report
-- p_driver filled -> the worker's report about that driver (p_order = the order it happened on)
create or replace function public.send_report(p_msg text, p_driver uuid default null, p_order uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare msg text := nullif(trim(coalesce(p_msg, '')), ''); new_id bigint;
begin
  if p_driver is null then
    if not coalesce(is_accountant(), false) then raise exception 'NOT_ALLOWED'; end if;
  else
    if not coalesce(is_worker(), false) then raise exception 'NOT_ALLOWED'; end if;
    if not exists (select 1 from drivers where id = p_driver) then raise exception 'NOT_FOUND'; end if;
  end if;
  if p_order is not null and not exists (select 1 from orders where id = p_order) then raise exception 'NOT_FOUND'; end if;
  if msg is null then raise exception 'EMPTY_MESSAGE'; end if;
  insert into staff_reports (by_user, body, driver_id, order_id)
  values (auth.uid(), left(msg, 4000), p_driver, p_order) returning id into new_id;
  return new_id;
end $$;

-- the owner / supervisor opened the reports: all of them are "seen"
create or replace function public.mark_reports_seen() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_owner(), false) then raise exception 'NOT_ALLOWED'; end if;
  update staff_reports set seen_at = now(), seen_by = auth.uid() where seen_at is null;
end $$;

revoke execute on function public.send_report(text, uuid, uuid), public.mark_reports_seen() from public, anon;
grant execute on function public.send_report(text, uuid, uuid), public.mark_reports_seen() to authenticated;

-- live: the owner hears about a new report right away
do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'staff_reports') then
    alter publication supabase_realtime add table public.staff_reports;
  end if;
end $$;
