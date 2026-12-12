-- =====================================================================
-- 0018: 📥 Warehouse arrivals: goods that come from a factory to the warehouse with NO client order
--   * the worker records them: factory (from the existing list only) + products (name, qty, color,
--     size, notes, photos). Number like IN-0001. He can edit / delete whenever he wants (no money in it).
--   * the owner and the supervisor see everything and can edit too; the accountant only looks.
--   * no prices anywhere. One warehouse, so no "where".
-- Run once after 0017 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

create sequence if not exists public.stock_arrival_no;

create table if not exists public.stock_arrivals (
  id           uuid primary key default gen_random_uuid(),
  arrival_no   text unique not null default ('IN-' || lpad(nextval('public.stock_arrival_no')::text, 4, '0')),
  factory_id   uuid references public.factories (id) on delete set null,
  notes        text,
  received_by  uuid references public.profiles (id) default auth.uid(),
  received_at  timestamptz not null default now(),
  edited_by    uuid references public.profiles (id),
  edited_at    timestamptz
);
create index if not exists stock_arrivals_at_idx on public.stock_arrivals (received_at desc);
create index if not exists stock_arrivals_factory_idx on public.stock_arrivals (factory_id);

create table if not exists public.stock_arrival_items (
  id          uuid primary key default gen_random_uuid(),
  arrival_id  uuid not null references public.stock_arrivals (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  qty         int not null default 1 check (qty between 1 and 9999),
  color       text,
  dimensions  text,
  notes       text,
  photos      text[] not null default '{}',
  position    int not null default 0
);
create index if not exists stock_arrival_items_arrival_idx on public.stock_arrival_items (arrival_id, position);

-- who: worker + owner/supervisor read and write, accountant reads. Employees: nothing (for now).
create or replace function public.can_see_arrivals() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_owner() or public.is_worker() or public.is_accountant(), false);
$$;
create or replace function public.can_write_arrivals() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_owner() or public.is_worker(), false);
$$;

alter table public.stock_arrivals enable row level security;
alter table public.stock_arrival_items enable row level security;
drop policy if exists "read arrivals" on public.stock_arrivals;
create policy "read arrivals" on public.stock_arrivals for select to authenticated using (public.can_see_arrivals());
drop policy if exists "read arrival items" on public.stock_arrival_items;
create policy "read arrival items" on public.stock_arrival_items for select to authenticated using (public.can_see_arrivals());
-- writing only through save_stock_arrival / delete_stock_arrival below

-- create (p_id null) or update one arrival with all its products, in one go
-- p_items: [{ "id": uuid|null, "name": "", "qty": 1, "color": "", "dimensions": "", "notes": "", "photos": ["arrivals/..."] }]
create or replace function public.save_stock_arrival(p_id uuid, p_factory uuid, p_notes text, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare aid uuid := p_id; it jsonb; pos int := 0; keep uuid[] := '{}'; iid uuid;
begin
  if not public.can_write_arrivals() then raise exception 'NOT_ALLOWED'; end if;
  if p_factory is null or not exists (select 1 from factories where id = p_factory) then raise exception 'CHOOSE_FACTORY'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'NO_PRODUCTS'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where length(trim(coalesce(e ->> 'name', ''))) = 0) then
    raise exception 'PRODUCT_NAME_MISSING';
  end if;

  if aid is null then
    insert into stock_arrivals (factory_id, notes) values (p_factory, nullif(trim(coalesce(p_notes, '')), '')) returning id into aid;
  else
    update stock_arrivals set factory_id = p_factory, notes = nullif(trim(coalesce(p_notes, '')), ''),
           edited_by = auth.uid(), edited_at = now()
     where id = aid;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    iid := nullif(it ->> 'id', '')::uuid;
    if iid is not null and exists (select 1 from stock_arrival_items where id = iid and arrival_id = aid) then
      update stock_arrival_items set name = trim(it ->> 'name'), qty = greatest(1, coalesce((it ->> 'qty')::int, 1)),
             color = nullif(trim(coalesce(it ->> 'color', '')), ''), dimensions = nullif(trim(coalesce(it ->> 'dimensions', '')), ''),
             notes = nullif(trim(coalesce(it ->> 'notes', '')), ''),
             photos = coalesce(array(select jsonb_array_elements_text(it -> 'photos')), '{}'), position = pos
       where id = iid;
    else
      insert into stock_arrival_items (arrival_id, name, qty, color, dimensions, notes, photos, position)
      values (aid, trim(it ->> 'name'), greatest(1, coalesce((it ->> 'qty')::int, 1)),
              nullif(trim(coalesce(it ->> 'color', '')), ''), nullif(trim(coalesce(it ->> 'dimensions', '')), ''),
              nullif(trim(coalesce(it ->> 'notes', '')), ''),
              coalesce(array(select jsonb_array_elements_text(it -> 'photos')), '{}'), pos)
      returning id into iid;
    end if;
    keep := keep || iid;
    pos := pos + 1;
  end loop;
  delete from stock_arrival_items where arrival_id = aid and not (id = any (keep));   -- products removed in the form
  return aid;
end $$;

create or replace function public.delete_stock_arrival(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write_arrivals() then raise exception 'NOT_ALLOWED'; end if;
  delete from stock_arrivals where id = p_id;
end $$;

revoke execute on function public.save_stock_arrival(uuid, uuid, text, jsonb), public.delete_stock_arrival(uuid),
  public.can_see_arrivals(), public.can_write_arrivals() from public, anon;
grant execute on function public.save_stock_arrival(uuid, uuid, text, jsonb), public.delete_stock_arrival(uuid),
  public.can_see_arrivals(), public.can_write_arrivals() to authenticated;

-- photos live in the same bucket under "arrivals/<id>/..."
drop policy if exists "view arrival photos" on storage.objects;
create policy "view arrival photos" on storage.objects for select to authenticated
  using (bucket_id = 'order-photos' and name like 'arrivals/%' and public.can_see_arrivals());
drop policy if exists "upload arrival photos" on storage.objects;
create policy "upload arrival photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'order-photos' and name like 'arrivals/%' and public.can_write_arrivals());
drop policy if exists "delete arrival photos" on storage.objects;
create policy "delete arrival photos" on storage.objects for delete to authenticated
  using (bucket_id = 'order-photos' and name like 'arrivals/%' and public.can_write_arrivals());

-- live: the owner hears about a new arrival; lists refresh by themselves
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stock_arrivals') then
    alter publication supabase_realtime add table public.stock_arrivals;
  end if;
end $$;
