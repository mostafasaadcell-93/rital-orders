-- Local test of 0012. Run on a fresh database after ALL migrations.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000c1','acc@x'),('00000000-0000-0000-0000-0000000000e1','dana@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000c1','Sami Accountant','sami','accountant',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Dana','dana','employee',true,'rital-damour');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','x'), ('22222222-2222-2222-2222-222222222222','zaatar-beirut','Karim','y');
insert into order_items (order_id, name, qty) values ('11111111-1111-1111-1111-111111111111','Salon',1),('22222222-2222-2222-2222-222222222222','Bed',1);
insert into order_private (order_id, deposit, payment_method, item_prices) values ('11111111-1111-1111-1111-111111111111', 500, 'Cash', '{}'), ('22222222-2222-2222-2222-222222222222', 0, null, '{}');
insert into order_payments (order_id, amount, method) values ('11111111-1111-1111-1111-111111111111', 300, 'Whish'), ('22222222-2222-2222-2222-222222222222', 1000, 'Cash');

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'accountant sees orders (2)' t, count(*) from orders;
select 'sees private (2)' t, count(*) from order_private;
select 'sees payments (2)' t, count(*) from order_payments;
select 'sees items (2)' t, count(*) from order_items;
do $$ begin
  update orders set client_name = 'X'; if found then raise exception 'FAIL: accountant edited an order'; end if;
  update order_payments set amount = 1; if found then raise exception 'FAIL: accountant edited a payment'; end if;
  delete from order_payments; if found then raise exception 'FAIL: accountant deleted a payment'; end if;
  update order_private set deposit = 0; if found then raise exception 'FAIL: accountant edited a deposit'; end if;
  begin insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111111', 5); raise exception 'FAIL: accountant added a payment';
  exception when insufficient_privilege then raise notice 'ok: cannot add payments'; end;
  begin insert into orders (branch_id, client_name, title) values ('rital-damour','a','b'); raise exception 'FAIL: accountant created an order';
  exception when insufficient_privilege then raise notice 'ok: cannot create orders'; end;
  raise notice 'ok: look only (no edits, no deletes)';
end $$;
select 'tick payment' t, set_payment_reviewed((select id from order_payments where method = 'Whish'), true);
select 'tick deposit' t, set_deposit_reviewed('11111111-1111-1111-1111-111111111111', true);
select 'ticked' t, (select count(*) from order_payments where reviewed_at is not null) payments, (select count(*) from order_private where deposit_reviewed_at is not null) deposits;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  begin perform set_payment_reviewed((select id from order_payments limit 1), true); raise exception 'FAIL: employee ticked';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: only the accountant ticks'; end;
end $$;
-- the owner changes the deposit -> the tick goes away
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update order_private set deposit = 600 where order_id = '11111111-1111-1111-1111-111111111111';
update order_payments set note = 'just a note' where method = 'Whish';
select 'deposit tick reset (t)' t, deposit_reviewed_at is null from order_private where order_id = '11111111-1111-1111-1111-111111111111';
select 'note-only change keeps the payment tick (t)' t, reviewed_at is not null from order_payments where method = 'Whish';
