-- =====================================================================
-- 0019: 📥 Warehouse arrivals get a BRANCH ("who are these products for?"), required when saving.
--   Employees now see the arrivals for THEIR branch (look only).
-- Run once after 0018 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================

alter table public.stock_arrivals add column if not exists branch_id text references public.branches (id);
create index if not exists stock_arrivals_branch_idx on public.stock_arrivals (branch_id);

-- who sees which arrival: owner / supervisor / worker / accountant all, an employee only his branch's
create or replace function public.can_see_arrival(p_branch text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_owner() or public.is_worker() or public.is_accountant()
                  or (p_branch is not null and p_branch = public.my_branch()), false);
$$;
revoke execute on function public.can_see_arrival(text) from public, anon;
grant execute on function public.can_see_arrival(text) to authenticated;

drop policy if exists "read arrivals" on public.stock_arrivals;
create policy "read arrivals" on public.stock_arrivals for select to authenticated
  using (public.can_see_arrival(branch_id));
drop policy if exists "read arrival items" on public.stock_arrival_items;
create policy "read arrival items" on public.stock_arrival_items for select to authenticated
  using (exists (select 1 from public.stock_arrivals a where a.id = arrival_id and public.can_see_arrival(a.branch_id)));

-- employees see the photos too
drop policy if exists "view arrival photos" on storage.objects;
create policy "view arrival photos" on storage.objects for select to authenticated
  using (bucket_id = 'order-photos' and name like 'arrivals/%' and (public.can_see_arrivals() or public.my_branch() is not null));

-- saving now needs the branch
drop function if exists public.save_stock_arrival(uuid, uuid, text, jsonb);
create or replace function public.save_stock_arrival(p_id uuid, p_factory uuid, p_branch text, p_notes text, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare aid uuid := p_id; it jsonb; pos int := 0; keep uuid[] := '{}'; iid uuid;
begin
  if not public.can_write_arrivals() then raise exception 'NOT_ALLOWED'; end if;
  if p_factory is null or not exists (select 1 from factories where id = p_factory) then raise exception 'CHOOSE_FACTORY'; end if;
  if p_branch is null or not exists (select 1 from branches where id = p_branch) then raise exception 'CHOOSE_BRANCH'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'NO_PRODUCTS'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where length(trim(coalesce(e ->> 'name', ''))) = 0) then
    raise exception 'PRODUCT_NAME_MISSING';
  end if;

  if aid is null then
    insert into stock_arrivals (factory_id, branch_id, notes)
    values (p_factory, p_branch, nullif(trim(coalesce(p_notes, '')), '')) returning id into aid;
  else
    update stock_arrivals set factory_id = p_factory, branch_id = p_branch, notes = nullif(trim(coalesce(p_notes, '')), ''),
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
  delete from stock_arrival_items where arrival_id = aid and not (id = any (keep));
  return aid;
end $$;
revoke execute on function public.save_stock_arrival(uuid, uuid, text, text, jsonb) from public, anon;
grant execute on function public.save_stock_arrival(uuid, uuid, text, text, jsonb) to authenticated;
