-- Local test of 0008: product factory, per-product received switches, problem reports.
-- Run on a fresh database after ALL migrations (not after test_rules.sql).
\set ON_ERROR_STOP 1
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a','owner@x'),
  ('00000000-0000-0000-0000-0000000000b1','ali@workers'),
  ('00000000-0000-0000-0000-0000000000e1','dana@workers'),
  ('00000000-0000-0000-0000-0000000000e2','zein@workers');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali Hassan','ali','worker',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Dana Aramoun','dana','employee',true,'rital-aramoun'),
  ('00000000-0000-0000-0000-0000000000e2','Zein Zaatar','zein','employee',true,'zaatar-beirut');

set role authenticated;
-- ===== Dana creates an order with 3 products, each from a factory =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','rital-aramoun','Mona','Salon');
insert into order_items (id, order_id, position, name, factory_id)
  select ('33333333-3333-3333-3333-33333333333' || n)::uuid, '11111111-1111-1111-1111-111111111111', n, 'Item ' || n,
         (select id from factories where sort = n)
    from generate_series(1, 3) n;
select 'factories on items' as t, string_agg(i.name || '=' || f.name, ', ' order by i.position)
  from order_items i join factories f on f.id = i.factory_id;
do $$ begin
  begin perform set_item_received('33333333-3333-3333-3333-333333333331', true); raise exception 'FAIL: employee switched a product';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: only the worker switches products'; end;
end $$;

-- ===== Ali (worker) =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'ali sees factory names' as t, string_agg(f.name, ', ' order by i.position)
  from order_items i join factories f on f.id = i.factory_id;
do $$ begin
  update order_items set received_at = now() where id = '33333333-3333-3333-3333-333333333331';
  if found then raise exception 'FAIL: worker wrote items directly'; end if;
  raise notice 'ok: worker cannot write items directly';
  begin perform mark_received('11111111-1111-1111-1111-111111111111'); raise exception 'FAIL: order received with products missing';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot receive the order before all products (%)', sqlerrm; end;
end $$;
select '1 of 3 on' as t, status, taken_by is not null as handled from set_item_received('33333333-3333-3333-3333-333333333331', true);
select '1 again (no double)' as t, status from set_item_received('33333333-3333-3333-3333-333333333331', true);
select '2 of 3 on' as t, status from set_item_received('33333333-3333-3333-3333-333333333332', true);
select 'problem reported' as t, report_item_issue('33333333-3333-3333-3333-333333333333', 'Wrong color, came beige not grey');
select '3 of 3 on -> in stock' as t, status, received_at is not null as has_date from set_item_received('33333333-3333-3333-3333-333333333333', true);
select '3 off -> back to pending' as t, status, received_at is null as cleared from set_item_received('33333333-3333-3333-3333-333333333333', false);
select '3 on again' as t, status from set_item_received('33333333-3333-3333-3333-333333333333', true);
select 'delivered' as t, status from mark_delivered('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin perform set_item_received('33333333-3333-3333-3333-333333333331', true); raise exception 'FAIL: switched ON after delivery';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: no switching ON after delivery'; end;
  begin perform report_item_issue('33333333-3333-3333-3333-333333333331', '   '); raise exception 'FAIL: empty report';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: empty report refused'; end;
end $$;

-- ===== owner sees everything live in the history =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'history' as t, e.kind, i.name, e.note, p.full_name
  from order_events e left join order_items i on i.id = e.item_id left join profiles p on p.id = e.by_user
 where e.order_id = '11111111-1111-1111-1111-111111111111' order by e.id;
select 'no "taken" line (must be 0)' as t, count(*) from order_events where kind = 'taken';
select 'item 3 problem' as t, issue from order_items where id = '33333333-3333-3333-3333-333333333333';

-- Zein (other branch) cannot clear it, Dana can
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
do $$ begin
  begin perform clear_item_issue('33333333-3333-3333-3333-333333333333'); raise exception 'FAIL: other branch cleared a problem';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: zein cannot touch aramoun problems'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'dana marks fixed' as t, clear_item_issue('33333333-3333-3333-3333-333333333333');
select 'problem gone' as t, issue is null from order_items where id = '33333333-3333-3333-3333-333333333333';

-- the owner's edit (upsert of the products) keeps the received switches + factory
update order_items set name = 'Item 1 (edited)' where id = '33333333-3333-3333-3333-333333333331';
select 'edit keeps received' as t, received_at is not null, factory_id is not null from order_items where id = '33333333-3333-3333-3333-333333333331';

-- a new product on an In Stock order -> back to Pending; removing it -> In Stock again
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into orders (id, branch_id, client_name, title) values ('44444444-4444-4444-4444-444444444444','rital-aramoun','B','B');
insert into order_items (id, order_id, name) values ('44444444-4444-4444-4444-444444444441','44444444-4444-4444-4444-444444444444','One');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'single product on' as t, status from set_item_received('44444444-4444-4444-4444-444444444441', true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into order_items (id, order_id, name) values ('44444444-4444-4444-4444-444444444442','44444444-4444-4444-4444-444444444444','Two');
select 'new product added' as t, status from orders where id = '44444444-4444-4444-4444-444444444444';
delete from order_items where id = '44444444-4444-4444-4444-444444444442';
select 'new product removed' as t, status from orders where id = '44444444-4444-4444-4444-444444444444';
