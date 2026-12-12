-- =====================================================================
-- 0024: ONE total price per order (no more price per product)
--   order_private.total = the price of all the products together (typed once when creating).
--   Then as before: - discount + delivery = grand total; - deposit - payments = still to pay.
--   Old orders that only have per-product prices keep working (they're added up when total is empty).
--   The employee money lock now also protects the total.
-- Run once (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================
alter table public.order_private add column if not exists total numeric(12,2) check (total is null or total >= 0);

-- the products' price of an order: the total, or (old orders) the per-product prices added up
create or replace function public.products_total(p_total numeric, p_prices jsonb, p_order uuid) returns numeric
language sql stable set search_path = public as $$
  select coalesce(p_total,
    (select coalesce(sum(i.qty * coalesce(nullif(p_prices ->> i.id::text, '')::numeric, 0)), 0) from order_items i where i.order_id = p_order));
$$;

-- the employee lock: the total is money too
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
    -- a price changed, or a new product got a price
    or exists (select 1 from jsonb_each_text(new.item_prices) n
               where coalesce(nullif(n.value, '')::numeric, 0) <> coalesce(nullif(old.item_prices ->> n.key, '')::numeric, 0))
    -- a price was dropped while the product is still there
    or exists (select 1 from jsonb_each_text(old.item_prices) o
               where not (new.item_prices ? o.key) and coalesce(nullif(o.value, '')::numeric, 0) <> 0
                 and exists (select 1 from order_items where id::text = o.key));
  if money_changed and lvl <> 'all' then raise exception 'MONEY_LOCKED'; end if;
  if (new.client_phone, new.client_address, new.owner_notes) is distinct from (old.client_phone, old.client_address, old.owner_notes)
     and lvl = 'none' then
    raise exception 'EDIT_LOCKED';
  end if;
  return new;
end $$;
