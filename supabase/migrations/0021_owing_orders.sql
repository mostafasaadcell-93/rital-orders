-- =====================================================================
-- 0021: delivered orders that still owe money, worked out by the database
--   (so an old unpaid order never drops out of the owner's / employee's "💰 Owed" list,
--    however many newer orders there are). Same rights as reading the orders themselves.
-- Safe to re-run.
-- =====================================================================
create or replace function public.owing_order_ids(p_branch text) returns setof uuid
language sql stable security invoker set search_path = public as $$
  select o.id
    from orders o
    join order_private p on p.order_id = o.id
   where o.branch_id = p_branch
     and o.status = 'delivered'
     and coalesce((select sum(i.qty * coalesce(nullif(p.item_prices ->> i.id::text, '')::numeric, 0))
                     from order_items i where i.order_id = o.id), 0)
         - p.discount + p.delivery_fee
         - p.deposit - coalesce((select sum(x.amount) from order_payments x where x.order_id = o.id), 0) > 0.001;
$$;
revoke execute on function public.owing_order_ids(text) from public, anon;
grant execute on function public.owing_order_ids(text) to authenticated;
