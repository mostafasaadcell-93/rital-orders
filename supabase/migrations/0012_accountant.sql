-- =====================================================================
-- 0012: the accountant
--   * a new kind of account: "accountant" (username + PIN, like employees)
--   * LOOK ONLY: reads every order's money (prices, deposits, payments) in all 3 branches,
--     can't create / edit / delete anything
--   * ✓ "Reviewed": the accountant ticks each payment (and each deposit) once checked
--     against the cash / the bank. If that payment or deposit changes later, the tick goes away.
-- Run once after 0011 (Dashboard -> SQL Editor). Safe to re-run.
-- Then update the manage-workers Edge Function (it creates accountant accounts).
-- =====================================================================
alter type public.app_role add value if not exists 'accountant';

create or replace function public.is_accountant() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role::text = 'accountant' and active);
$$;
revoke execute on function public.is_accountant() from anon;

-- ---------- reading (select only) ----------
drop policy if exists "accountant reads orders"   on public.orders;
drop policy if exists "accountant reads items"    on public.order_items;
drop policy if exists "accountant reads private"  on public.order_private;
drop policy if exists "accountant reads payments" on public.order_payments;
create policy "accountant reads orders"   on public.orders         for select to authenticated using (public.is_accountant());
create policy "accountant reads items"    on public.order_items    for select to authenticated using (public.is_accountant());
create policy "accountant reads private"  on public.order_private  for select to authenticated using (public.is_accountant());
create policy "accountant reads payments" on public.order_payments for select to authenticated using (public.is_accountant());

-- ---------- ✓ reviewed ----------
alter table public.order_payments add column if not exists reviewed_at timestamptz;
alter table public.order_payments add column if not exists reviewed_by uuid references public.profiles (id);
alter table public.order_private  add column if not exists deposit_reviewed_at timestamptz;
alter table public.order_private  add column if not exists deposit_reviewed_by uuid references public.profiles (id);

create or replace function public.set_payment_reviewed(p_payment bigint, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_accountant() then raise exception 'NOT_ALLOWED'; end if;
  update order_payments
     set reviewed_at = case when p_on then now() end, reviewed_by = case when p_on then auth.uid() end
   where id = p_payment;
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

create or replace function public.set_deposit_reviewed(p_order uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_accountant() then raise exception 'NOT_ALLOWED'; end if;
  update order_private
     set deposit_reviewed_at = case when p_on then now() end, deposit_reviewed_by = case when p_on then auth.uid() end
   where order_id = p_order;
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

revoke execute on function public.set_payment_reviewed(bigint, boolean), public.set_deposit_reviewed(uuid, boolean) from public, anon;
grant execute on function public.set_payment_reviewed(bigint, boolean), public.set_deposit_reviewed(uuid, boolean) to authenticated;

-- a ticked payment / deposit that is changed afterwards is no longer "reviewed"
create or replace function public.payment_review_reset() returns trigger
language plpgsql as $$
begin
  if (new.amount, new.method, new.paid_at) is distinct from (old.amount, old.method, old.paid_at) then
    new.reviewed_at := null; new.reviewed_by := null;
  end if;
  return new;
end $$;
drop trigger if exists payment_review_reset on public.order_payments;
create trigger payment_review_reset before update on public.order_payments
  for each row execute function public.payment_review_reset();

create or replace function public.deposit_review_reset() returns trigger
language plpgsql as $$
begin
  if (new.deposit, new.payment_method) is distinct from (old.deposit, old.payment_method) then
    new.deposit_reviewed_at := null; new.deposit_reviewed_by := null;
  end if;
  return new;
end $$;
drop trigger if exists deposit_review_reset on public.order_private;
create trigger deposit_review_reset before update on public.order_private
  for each row execute function public.deposit_review_reset();
