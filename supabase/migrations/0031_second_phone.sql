-- =====================================================================
-- 0031: a second client phone number
--   📞 Phone 1 is required in the app (old orders may have none), 📞 Phone 2 is optional.
--   Phone 2 is private like phone 1 (order_private), locked like the other details for employees,
--   searchable, and given to the 🚚 delivery supervisor with phone 1.
-- Run after 0030. Safe to re-run.
-- =====================================================================
alter table public.order_private add column if not exists client_phone2 text;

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
  if (new.client_phone, new.client_phone2, new.client_address, new.owner_notes) is distinct from (old.client_phone, old.client_phone2, old.client_address, old.owner_notes)
     and lvl not in ('all', 'details') then
    raise exception 'EDIT_LOCKED';
  end if;
  return new;
end $$;
revoke execute on function public.guard_employee_private() from public, anon, authenticated;

-- 🔎 search finds a client by either number (numbers are matched in the database, never sent to workers)
create or replace function public.search_orders(p_q text) returns setof uuid
language plpgsql stable security definer set search_path = public as $$
declare
  q      text := search_norm(p_q);
  words  text[] := array_remove(string_to_array(search_norm(p_q), ' '), '');
  digits text := public.phone_core(p_q);
begin
  if length(q) < 2 then return; end if;
  return query
  select o.id
    from orders o
    join branches b on b.id = o.branch_id
    left join order_private p on p.order_id = o.id
   where can_read_branch(o.branch_id)
     and (
          (length(digits) >= 6 and (public.phone_core(p.client_phone) like '%' || digits || '%'
                                   or public.phone_core(p.client_phone2) like '%' || digits || '%'))
       or not exists (
            select 1 from unnest(words) w
             where not (
                  search_norm(concat_ws(' ', o.order_no, o.client_name, o.title, o.notes, b.name, b.brand)) like '%' || w || '%'
               or exists (select 1 from order_items i left join factories f on f.id = i.factory_id
                           where i.order_id = o.id
                             and search_norm(concat_ws(' ', i.name, i.code, i.color, i.dimensions, i.custom_notes, f.name, f.name_ar)) like '%' || w || '%')
               or sounds_like(w, o.client_name)))
     )
   order by o.created_at desc
   limit 200;
end $$;
revoke execute on function public.search_orders(text) from public, anon;
grant execute on function public.search_orders(text) to authenticated;

-- 🚚 the delivery supervisor gets both numbers
drop function if exists public.delivery_info(uuid[]);
create or replace function public.delivery_info(p_ids uuid[])
returns table (order_id uuid, client_phone text, client_phone2 text, client_address text)
language sql stable security definer set search_path = public as $$
  select p.order_id, p.client_phone, p.client_phone2, p.client_address
    from order_private p
   where p.order_id = any (p_ids) and coalesce(public.is_delivery() or public.is_owner(), false);
$$;
revoke execute on function public.delivery_info(uuid[]) from public, anon;
grant execute on function public.delivery_info(uuid[]) to authenticated;
