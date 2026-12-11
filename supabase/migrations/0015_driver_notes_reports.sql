-- =====================================================================
-- 0015: notes for the driver + the accountant's reports to the owner
--   * the worker (and the owner / the branch's employees) write "notes for the driver" on an order
--     -> kept on the order (everyone on that order sees them) + can be sent to the driver on WhatsApp
--   * the worker and the accountant can see who the order's driver is (name + phone), still no editing
--   * the accountant writes general reports -> only the owner and the supervisor read them,
--     and she sees when they were read
-- Run once after 0014 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

-- who drives the order: the worker and the accountant can read the drivers list (no changes)
drop policy if exists "team reads drivers" on public.drivers;
create policy "team reads drivers" on public.drivers for select to authenticated
  using (public.is_worker() or public.is_accountant());

-- a note for the driver (written in the order's history as 'for_driver')
create or replace function public.add_driver_note(p_order uuid, p_msg text) returns void
language plpgsql security definer set search_path = public as $$
declare msg text := nullif(trim(coalesce(p_msg, '')), '');
begin
  if not exists (select 1 from orders where id = p_order) then raise exception 'NOT_FOUND'; end if;
  if not coalesce(is_worker() or can_manage_branch(order_branch(p_order)), false) then raise exception 'NOT_ALLOWED'; end if;
  if msg is null then raise exception 'EMPTY_MESSAGE'; end if;
  insert into order_events (order_id, kind, by_user, note) values (p_order, 'for_driver', auth.uid(), left(msg, 2000));
  update orders set updated_at = now() where id = p_order;   -- lists refresh live
end $$;
revoke execute on function public.add_driver_note(uuid, text) from public, anon;
grant execute on function public.add_driver_note(uuid, text) to authenticated;

-- the accountant's reports to the owner
create table if not exists public.staff_reports (
  id          bigserial primary key,
  by_user     uuid not null references public.profiles (id) default auth.uid(),
  body        text not null check (length(trim(body)) between 1 and 4000),
  created_at  timestamptz not null default now(),
  seen_at     timestamptz,
  seen_by     uuid references public.profiles (id)
);
create index if not exists staff_reports_created_idx on public.staff_reports (created_at desc);

alter table public.staff_reports enable row level security;
drop policy if exists "owner and writer read reports" on public.staff_reports;
create policy "owner and writer read reports" on public.staff_reports for select to authenticated
  using (public.is_owner() or by_user = auth.uid());
-- no insert / update / delete for anyone: only through the two functions below

create or replace function public.send_report(p_msg text) returns bigint
language plpgsql security definer set search_path = public as $$
declare msg text := nullif(trim(coalesce(p_msg, '')), ''); new_id bigint;
begin
  if not coalesce(is_accountant(), false) then raise exception 'NOT_ALLOWED'; end if;
  if msg is null then raise exception 'EMPTY_MESSAGE'; end if;
  insert into staff_reports (by_user, body) values (auth.uid(), left(msg, 4000)) returning id into new_id;
  return new_id;
end $$;

-- the owner / supervisor opened the reports: all of them are "seen"
create or replace function public.mark_reports_seen() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_owner(), false) then raise exception 'NOT_ALLOWED'; end if;
  update staff_reports set seen_at = now(), seen_by = auth.uid() where seen_at is null;
end $$;

revoke execute on function public.send_report(text), public.mark_reports_seen() from public, anon;
grant execute on function public.send_report(text), public.mark_reports_seen() to authenticated;

-- live: the owner hears about a new report right away
do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'staff_reports') then
    alter publication supabase_realtime add table public.staff_reports;
  end if;
end $$;
