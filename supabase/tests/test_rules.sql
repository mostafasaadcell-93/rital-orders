-- Local test of the rules: lock, price hiding, worker steps, owner override.
\set ON_ERROR_STOP 1
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a','owner@x'),
  ('00000000-0000-0000-0000-0000000000b1','ali@workers'),
  ('00000000-0000-0000-0000-0000000000b2','sami@workers'),
  ('00000000-0000-0000-0000-0000000000b3','gone@workers');
insert into profiles (id, full_name, username, role, active) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true),
  ('00000000-0000-0000-0000-0000000000b1','Ali Hassan','ali','worker',true),
  ('00000000-0000-0000-0000-0000000000b2','Sami Khalil','sami','worker',true),
  ('00000000-0000-0000-0000-0000000000b3','Old Worker','gone','worker',false);

-- ===== owner creates 2 orders =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into orders (id, branch_id, client_name, title) values
  ('11111111-1111-1111-1111-111111111111','rital-aramoun','Mona Haddad','Perla salon'),
  ('22222222-2222-2222-2222-222222222222','zaatar-beirut','Karim Aoun','Dining set');
insert into orders (branch_id, client_name, title) values ('rital-aramoun','X','Second Aramoun');
insert into order_items (id, order_id, name, qty) values
  ('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111','Perla Salon',1);
insert into order_private (order_id, client_phone, item_prices, deposit) values
  ('11111111-1111-1111-1111-111111111111','+961 3 000000','{"33333333-3333-3333-3333-333333333333": 1800}',500);
select 'order numbers' as t, string_agg(order_no, ', ' order by order_no) from orders;

-- ===== worker Ali =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'ali sees orders' as t, count(*) from orders;
select 'ali sees PRICES rows (must be 0)' as t, count(*) from order_private;
do $$ begin
  update orders set status='delivered' where id='11111111-1111-1111-1111-111111111111';
  if found then raise exception 'FAIL: worker updated order directly'; end if;
  raise notice 'ok: worker cannot update orders directly';
end $$;
do $$ begin
  begin perform mark_received('11111111-1111-1111-1111-111111111111');
    raise exception 'FAIL: received before taking';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok: cannot mark received before taking (%)', sqlerrm; end;
end $$;
select 'ali takes' as t, order_no, taken_by is not null from take_order('11111111-1111-1111-1111-111111111111');

-- ===== worker Sami tries the same order =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
do $$ begin
  begin perform take_order('11111111-1111-1111-1111-111111111111');
    raise exception 'FAIL: double take';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok: blocked -> %', sqlerrm; end;
  begin perform mark_received('11111111-1111-1111-1111-111111111111');
    raise exception 'FAIL: sami moved ali''s order';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok: sami cannot move ali''s order'; end;
end $$;

-- ===== inactive worker =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select 'inactive sees orders (must be 0)' as t, count(*) from orders;
do $$ begin
  begin perform take_order('22222222-2222-2222-2222-222222222222'); raise exception 'FAIL: inactive took';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: inactive blocked'; end;
end $$;

-- ===== anon =====
reset request.jwt.claim.sub;
set role anon;
select 'anon sees orders (must be 0)' as t, count(*) from orders;
set role authenticated;

-- ===== Ali finishes his steps =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
-- since 0008: each product is switched ON; the order goes In Stock by itself
select set_item_received(id, true) from order_items where order_id = '11111111-1111-1111-1111-111111111111';
select 'received' as t, status from orders where id = '11111111-1111-1111-1111-111111111111';
select 'delivered' as t, status from mark_delivered('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin perform mark_delivered('11111111-1111-1111-1111-111111111111'); raise exception 'FAIL: delivered twice';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot repeat step'; end;
end $$;

-- ===== owner override (urgent): back to in stock + unassign =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update orders set status='in_stock', delivered_at=null, taken_by=null, taken_at=null
 where id='11111111-1111-1111-1111-111111111111';
select 'owner sees prices' as t, item_prices, deposit from order_private;
select 'history' as t, e.kind, p.full_name from order_events e left join profiles p on p.id=e.by_user
 where order_id='11111111-1111-1111-1111-111111111111' order by e.id;

-- ===== 0003: payments are owner-only, events remember the previous taker =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into order_payments (order_id, amount, method) values ('11111111-1111-1111-1111-111111111111', 300, 'Cash');
select 'owner sees payments' as t, count(*) from order_payments;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'ali sees payments (must be 0)' as t, count(*) from order_payments;
do $$ begin
  begin insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111111', 1);
    raise exception 'FAIL: worker added a payment';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: worker cannot add payments'; end;
end $$;
select 'ali takes again' as t, order_no from take_order('11111111-1111-1111-1111-111111111111');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update orders set taken_by = null, taken_at = null where id = '11111111-1111-1111-1111-111111111111';
select 'released event remembers ali' as t, kind, (prev_taker = '00000000-0000-0000-0000-0000000000b1') as was_ali
  from order_events where order_id = '11111111-1111-1111-1111-111111111111' order by id desc limit 1;

-- ===== 0005: employees are locked to their branch =====
reset role;
insert into auth.users values ('00000000-0000-0000-0000-0000000000e1','dana@workers'), ('00000000-0000-0000-0000-0000000000e2','zein@workers');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-0000000000e1','Dana Aramoun','dana','employee',true,'rital-aramoun'),
  ('00000000-0000-0000-0000-0000000000e2','Zein Zaatar','zein','employee',true,'zaatar-beirut');
set role authenticated;

-- Dana (Rital Aramoun)
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'dana sees branches of orders (must be only rital-aramoun)' as t, string_agg(distinct branch_id, ',') from orders;
select 'dana sees aramoun prices (must be 1)' as t, count(*) from order_private;
select 'dana sees aramoun payments (must be >=1)' as t, count(*) from order_payments;
insert into orders (id, branch_id, client_name, title) values ('55555555-5555-5555-5555-555555555555','rital-aramoun','Dana client','Dana order');
insert into order_private (order_id, item_prices, deposit) values ('55555555-5555-5555-5555-555555555555','{}',100);
select 'dana created' as t, order_no from orders where id='55555555-5555-5555-5555-555555555555';
do $$ begin
  begin insert into orders (branch_id, client_name, title) values ('zaatar-beirut','X','Y');
    raise exception 'FAIL: employee created order in another branch';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: dana cannot create in Zaatar'; end;
  begin update orders set branch_id='zaatar-beirut' where id='55555555-5555-5555-5555-555555555555';
    raise exception 'FAIL: employee moved order to another branch';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: dana cannot move order to another branch'; end;
  update orders set status='delivered' where id='22222222-2222-2222-2222-222222222222';
  if found then raise exception 'FAIL: employee changed another branch'; end if;
  raise notice 'ok: dana cannot touch Zaatar orders';
  delete from orders where id='55555555-5555-5555-5555-555555555555';
  if found then raise exception 'FAIL: employee deleted an order'; end if;
  raise notice 'ok: dana cannot delete';
  begin perform take_order('55555555-5555-5555-5555-555555555555'); raise exception 'FAIL: employee took order';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employees cannot take orders'; end;
end $$;
update orders set status='in_stock' where id='55555555-5555-5555-5555-555555555555';
select 'dana urgent status change' as t, status from orders where id='55555555-5555-5555-5555-555555555555';

-- Zein (Zaatar) cannot see Dana's order or its prices
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select 'zein sees aramoun orders (must be 0)' as t, count(*) from orders where branch_id='rital-aramoun';
select 'zein sees aramoun prices (must be 0)' as t, count(*) from order_private p join orders o on o.id=p.order_id where o.branch_id='rital-aramoun';
select 'zein sees zaatar orders (must be 1)' as t, count(*) from orders where branch_id='zaatar-beirut';

-- worker still sees all branches, no prices
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select 'sami sees all branches' as t, string_agg(distinct branch_id, ',' order by branch_id) from orders;
select 'sami sees prices (must be 0)' as t, count(*) from order_private;
select 'sami takes dana order' as t, order_no from take_order('55555555-5555-5555-5555-555555555555');

-- ===== 0006: factories =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'owner sees factories (must be 2)' as t, count(*) from factories;
insert into factories (name, sort) values ('Test Factory', 3);
insert into factory_sends (order_id, factory_id, item_ids)
  select '11111111-1111-1111-1111-111111111111', id, array['33333333-3333-3333-3333-333333333333']::uuid[] from factories where name='Assaf Factory';

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';  -- Dana, Aramoun employee
select 'dana sees factories (must be 3)' as t, count(*) from factories;
select 'dana sees aramoun sends (must be 1)' as t, count(*) from factory_sends;
insert into factory_sends (order_id, factory_id, item_ids)
  select '55555555-5555-5555-5555-555555555555', id, array['33333333-3333-3333-3333-333333333333']::uuid[] from factories where name='Kassem Factory';
do $$ begin
  begin insert into factories (name) values ('Dana Factory'); raise exception 'FAIL: employee added a factory';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employees cannot add factories'; end;
  begin insert into factory_sends (order_id, factory_id, item_ids)
      select '22222222-2222-2222-2222-222222222222', id, array['33333333-3333-3333-3333-333333333333']::uuid[] from factories limit 1;
    raise exception 'FAIL: employee sent another branch order to a factory';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: dana cannot send Zaatar orders'; end;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';  -- Zein, Zaatar employee
select 'zein sees aramoun sends (must be 0)' as t, count(*) from factory_sends;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';  -- worker
select 'worker sees factories (must be 0)' as t, count(*) from factories;
select 'worker sees sends (must be 0)' as t, count(*) from factory_sends;
