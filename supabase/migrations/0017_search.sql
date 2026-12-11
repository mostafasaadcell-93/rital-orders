-- =====================================================================
-- 0017: search everything in an order (for the worker, and anyone who reads orders)
--   order no, client, title, notes, branch, products (name, code, color, size, special notes),
--   factories, and the client's PHONE: the phone is matched here, inside the database,
--   and never sent to the worker. He only gets "this order matches".
--   Also finds old orders (older than the 3 months the worker's History shows).
-- Run once after 0016 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================
-- "+961 3 123 456", "03 123456", "3123456" -> "3123456" (no country code, no leading 0)
create or replace function public.phone_core(p text) returns text
language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^(00)?961', ''), '^0+', '');
$$;

create or replace function public.search_orders(p_q text) returns setof uuid
language plpgsql stable security definer set search_path = public as $$
declare
  q      text := lower(trim(coalesce(p_q, '')));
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
          lower(concat_ws(' ', o.order_no, o.client_name, o.title, o.notes, b.name, b.brand)) like '%' || q || '%'
       or exists (select 1 from order_items i left join factories f on f.id = i.factory_id
                   where i.order_id = o.id
                     and lower(concat_ws(' ', i.name, i.code, i.color, i.dimensions, i.custom_notes, f.name, f.name_ar)) like '%' || q || '%')
       -- phone: at least 6 digits, so nobody can guess numbers one digit at a time
       or (length(digits) >= 6 and public.phone_core(p.client_phone) like '%' || digits || '%')
     )
   order by o.created_at desc
   limit 200;
end $$;
revoke execute on function public.search_orders(text) from public, anon;
grant execute on function public.search_orders(text) to authenticated;
