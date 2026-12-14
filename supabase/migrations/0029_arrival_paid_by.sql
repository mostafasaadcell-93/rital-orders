-- =====================================================================
-- 0029: 💳 "Paid by" on warehouse arrivals
--   When goods come in, the worker says who paid for them: Rital Damour, or Rital Aramoun + Gallery Zaatar
--   (one group). It is only a label: the products stay 🟡 Available and still go out with ➡️ Send out
--   (to a client order or to any of the 3 showrooms).
--   Arrivals saved before this get it from the branch they had (Damour -> damour, the others -> aramoun_zaatar).
-- Safe to re-run.
-- =====================================================================
alter table public.stock_arrivals add column if not exists paid_by text
  check (paid_by is null or paid_by in ('damour', 'aramoun_zaatar'));

update public.stock_arrivals
   set paid_by = case when branch_id = 'rital-damour' then 'damour' else 'aramoun_zaatar' end
 where paid_by is null and branch_id is not null;

-- one version only (old app versions send 5 arguments: p_paid_by then stays empty)
drop function if exists public.save_stock_arrival(uuid, uuid, text, text, jsonb);
create or replace function public.save_stock_arrival(p_id uuid, p_factory uuid, p_branch text, p_notes text, p_items jsonb, p_paid_by text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare aid uuid := p_id; it jsonb; pos int := 0; keep uuid[] := '{}'; iid uuid; q int;
begin
  -- p_branch is ignored (kept so older app versions still save). p_paid_by: who paid for these products.
  if not public.can_write_arrivals() then raise exception 'NOT_ALLOWED'; end if;
  if p_factory is null or not exists (select 1 from factories where id = p_factory) then raise exception 'CHOOSE_FACTORY'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'NO_PRODUCTS'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where length(trim(coalesce(e ->> 'name', ''))) = 0) then
    raise exception 'PRODUCT_NAME_MISSING';
  end if;

  if p_paid_by is not null and p_paid_by not in ('damour', 'aramoun_zaatar') then raise exception 'CHOOSE_PAYER'; end if;
  if aid is null then
    if p_paid_by is null then raise exception 'CHOOSE_PAYER'; end if;
    insert into stock_arrivals (factory_id, notes, paid_by)
    values (p_factory, nullif(trim(coalesce(p_notes, '')), ''), p_paid_by) returning id into aid;
  else
    update stock_arrivals set factory_id = p_factory, notes = nullif(trim(coalesce(p_notes, '')), ''),
           paid_by = coalesce(p_paid_by, paid_by),
           edited_by = auth.uid(), edited_at = now()
     where id = aid;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    iid := nullif(it ->> 'id', '')::uuid;
    q := greatest(1, coalesce((it ->> 'qty')::int, 1));
    if iid is not null and exists (select 1 from stock_arrival_items where id = iid and arrival_id = aid) then
      if q < coalesce((select sum(qty) from stock_moves where arrival_item_id = iid and undone_at is null), 0) then
        raise exception 'QTY_BELOW_SENT';
      end if;
      update stock_arrival_items set name = trim(it ->> 'name'), qty = q,
             color = nullif(trim(coalesce(it ->> 'color', '')), ''), dimensions = nullif(trim(coalesce(it ->> 'dimensions', '')), ''),
             notes = nullif(trim(coalesce(it ->> 'notes', '')), ''),
             photos = coalesce(array(select jsonb_array_elements_text(it -> 'photos')), '{}'), position = pos
       where id = iid;
    else
      insert into stock_arrival_items (arrival_id, name, qty, color, dimensions, notes, photos, position)
      values (aid, trim(it ->> 'name'), q,
              nullif(trim(coalesce(it ->> 'color', '')), ''), nullif(trim(coalesce(it ->> 'dimensions', '')), ''),
              nullif(trim(coalesce(it ->> 'notes', '')), ''),
              coalesce(array(select jsonb_array_elements_text(it -> 'photos')), '{}'), pos)
      returning id into iid;
    end if;
    keep := keep || iid;
    pos := pos + 1;
  end loop;
  if exists (select 1 from stock_arrival_items i where i.arrival_id = aid and not (i.id = any (keep))
              and exists (select 1 from stock_moves m where m.arrival_item_id = i.id)) then
    raise exception 'ALREADY_SENT';
  end if;
  delete from stock_arrival_items where arrival_id = aid and not (id = any (keep));
  return aid;
end $$;
revoke execute on function public.save_stock_arrival(uuid, uuid, text, text, jsonb, text) from public, anon;
grant execute on function public.save_stock_arrival(uuid, uuid, text, text, jsonb, text) to authenticated;

-- the 🟡 Available list shows it too (new column at the end)
create or replace view public.stock_available with (security_invoker = true) as
  select i.id as item_id, i.arrival_id, i.name, i.qty, i.color, i.dimensions, i.notes, i.photos,
         a.arrival_no, a.factory_id, a.received_at,
         i.qty - coalesce((select sum(m.qty) from public.stock_moves m where m.arrival_item_id = i.id and m.undone_at is null), 0)::int as left_qty,
         a.paid_by
    from public.stock_arrival_items i
    join public.stock_arrivals a on a.id = i.arrival_id;
grant select on public.stock_available to authenticated;
