\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000e1','e@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour');
set role authenticated;
-- the employee creates an order with ONE total
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (id, branch_id, client_name, title, status) values ('11111111-1111-1111-1111-111111111111','rital-damour','Mona','Salon','delivered');
insert into order_items (order_id, name, qty) values ('11111111-1111-1111-1111-111111111111','Sofa',2),('11111111-1111-1111-1111-111111111111','Table',1);
insert into order_private (order_id, total, discount, delivery_fee, deposit) values ('11111111-1111-1111-1111-111111111111', 2000, 100, 50, 500);
select 'products total = typed total' t, products_total(p.total, p.item_prices, p.order_id) from order_private p;
do $$ begin
  begin update order_private set total = 1; raise exception 'FAIL: employee changed the total';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: total locked for the employee (%)', sqlerrm; end;
  begin update order_private set total = -5; raise exception 'FAIL: negative';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: no negative total'; end;
end $$;
update order_private set total = total, deposit = deposit;   -- the app's unchanged save
select 'unchanged save ok' t;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'owner: still owes 2000-100+50-500 = 1450 -> in owing list' t, count(*) from owing_order_ids('rital-damour');
-- an OLD order with per-product prices and no total still works
insert into orders (id, branch_id, client_name, title, status) values ('11111111-1111-1111-1111-111111111112','rital-damour','Old','x','delivered');
insert into order_items (id, order_id, name, qty) values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111112','Bed',2);
insert into order_private (order_id, item_prices, deposit) values ('11111111-1111-1111-1111-111111111112','{"22222222-2222-2222-2222-222222222222": 300}', 600);
select 'old order: 2 x 300 = 600, fully paid -> not owing' t, products_total(null, '{"22222222-2222-2222-2222-222222222222": 300}', '11111111-1111-1111-1111-111111111112'),
  (select count(*) from owing_order_ids('rital-damour') x where x = '11111111-1111-1111-1111-111111111112');
update order_private set total = 2000 where order_id = '11111111-1111-1111-1111-111111111111';
