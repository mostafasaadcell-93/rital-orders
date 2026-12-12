\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000e1','e@x'),('00000000-0000-0000-0000-0000000000b1','w@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null);
-- 3 delivered Damour orders: owes 500, fully paid, paid by extra payment
insert into orders (id, branch_id, client_name, title, status) values
  ('11111111-1111-1111-1111-111111111111','rital-damour','Owes','x','delivered'),
  ('11111111-1111-1111-1111-111111111112','rital-damour','Paid','x','delivered'),
  ('11111111-1111-1111-1111-111111111113','rital-damour','Paid later','x','delivered'),
  ('11111111-1111-1111-1111-111111111114','rital-damour','Not delivered','x','pending');
insert into order_items (id, order_id, name, qty) values
  ('22222222-2222-2222-2222-222222222221','11111111-1111-1111-1111-111111111111','Sofa',2),
  ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111112','Bed',1),
  ('22222222-2222-2222-2222-222222222223','11111111-1111-1111-1111-111111111113','Table',1),
  ('22222222-2222-2222-2222-222222222224','11111111-1111-1111-1111-111111111114','Chair',1);
insert into order_private (order_id, item_prices, deposit, discount, delivery_fee) values
  ('11111111-1111-1111-1111-111111111111','{"22222222-2222-2222-2222-222222222221": 400}', 300, 50, 50),
  ('11111111-1111-1111-1111-111111111112','{"22222222-2222-2222-2222-222222222222": 900}', 900, 0, 0),
  ('11111111-1111-1111-1111-111111111113','{"22222222-2222-2222-2222-222222222223": 600}', 100, 0, 0),
  ('11111111-1111-1111-1111-111111111114','{"22222222-2222-2222-2222-222222222224": 600}', 0, 0, 0);
insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111113', 500);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'owner: only "Owes" (800-50+50-300 = 500)' t, string_agg(o.client_name, ',') from orders o where o.id in (select owing_order_ids('rital-damour'));
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'Damour employee: same' t, count(*) from owing_order_ids('rital-damour');
select 'Damour employee asking Zaatar: 0' t, count(*) from owing_order_ids('zaatar-beirut');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'worker (no money access): 0' t, count(*) from owing_order_ids('rital-damour');
