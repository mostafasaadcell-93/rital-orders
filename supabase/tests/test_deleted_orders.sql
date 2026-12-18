\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000e1','e@x'),
  ('00000000-0000-0000-0000-0000000000b1','w@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null);
set role authenticated;

-- a full order: 2 products (1 received), client details, deposit, 2 payments, a factory PDF, a warehouse send-out
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (id, branch_id, client_name, title, delivery_date, factory_date) values
  ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','Sofa','2026-12-30','2026-12-25');
insert into order_items (id, order_id, position, name, color, qty, photos) values
  ('33333333-3333-3333-3333-333333333331','11111111-1111-1111-1111-111111111111',0,'Sofa','Grey',1,'{a/1.jpg,a/2.jpg}'),
  ('33333333-3333-3333-3333-333333333332','11111111-1111-1111-1111-111111111111',1,'Table',null,2,'{}');
insert into order_private (order_id, total, deposit, client_phone, client_phone2, client_address)
  values ('11111111-1111-1111-1111-111111111111', 1000, 200, '70111222', '03111222', 'Damour main road');
insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111111', 100);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111111', 50);
insert into factory_sends (order_id, factory_id, item_ids) values ('11111111-1111-1111-1111-111111111111', (select id from factories order by sort limit 1), '{33333333-3333-3333-3333-333333333331}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select save_stock_arrival(null, (select id from factories order by sort limit 1), null, null, '[{"name":"Sofa","qty":3}]', 'damour') is not null as arrival;
select send_stock((select id from stock_arrival_items where name='Sofa'), 1, 'client', null, '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333331', false, null) > 0 as sent;

reset role;
create temp table before_snap as select
  (select to_jsonb(o) - 'updated_at' from orders o where id='11111111-1111-1111-1111-111111111111') o,
  (select jsonb_agg(to_jsonb(i) order by position) from order_items i) i,
  (select to_jsonb(p) - 'updated_at' from order_private p) p,
  (select jsonb_agg(to_jsonb(x) order by id) from order_payments x) pay,
  (select jsonb_agg(to_jsonb(e) order by id) from order_events e) ev,
  (select jsonb_agg(to_jsonb(f)) from factory_sends f) fs,
  (select jsonb_agg(jsonb_build_object('to_order',to_order,'to_order_item',to_order_item)) from stock_moves) mv,
  (select last from order_counters where branch_id='rital-damour') ctr;
grant select on before_snap to authenticated;
select 'before' t, (select order_no from orders), (select status from orders), (select count(*) from order_events) events, (select count(*) from order_payments) payments;

-- the owner deletes it
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from orders where id = '11111111-1111-1111-1111-111111111111';
reset role;
select 'after delete' t, (select count(*) from orders) orders, (select count(*) from order_items) items, (select count(*) from order_payments) pays,
  (select count(*) from deleted_orders) archived, (select to_order is null from stock_moves limit 1) move_unlinked;
do $$ begin
  if (select count(*) from deleted_orders) <> 1 then raise exception 'FAIL: not archived'; end if;
  if (select deleted_by from deleted_orders) <> '00000000-0000-0000-0000-00000000000a' then raise exception 'FAIL: deleted_by'; end if;
  if (select jsonb_array_length(data->'items') from deleted_orders) <> 2 then raise exception 'FAIL: items not archived'; end if;
  if (select data->'private'->>'client_phone2' from deleted_orders) <> '03111222' then raise exception 'FAIL: private not archived'; end if;
end $$;

-- an employee cannot see the archive or restore
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'employee sees archive' t, count(*) from deleted_orders;
do $$ begin
  begin perform restore_deleted_order((select max(id) from deleted_orders)); raise exception 'FAIL: employee restored';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee cannot restore (%)', sqlerrm; end;
end $$;

-- the owner restores it
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select restore_deleted_order((select id from deleted_orders)) = '11111111-1111-1111-1111-111111111111' as restored;
reset role;
select 'after restore' t, (select order_no from orders), (select status from orders), (select count(*) from order_events) events,
  (select string_agg(kind, ',' order by id) from order_events) kinds;
do $$ declare b before_snap; begin
  select * into b from before_snap;
  if (select to_jsonb(o) - 'updated_at' from orders o) <> b.o then raise exception 'FAIL: order differs % vs %', (select to_jsonb(o) - 'updated_at' from orders o), b.o; end if;
  if (select jsonb_agg(to_jsonb(i) order by position) from order_items i) <> b.i then raise exception 'FAIL: items differ'; end if;
  if (select to_jsonb(p) - 'updated_at' from order_private p) <> b.p then raise exception 'FAIL: private differs'; end if;
  if (select jsonb_agg(to_jsonb(x) order by id) from order_payments x) <> b.pay then raise exception 'FAIL: payments differ (names/times)'; end if;
  if (select jsonb_agg(to_jsonb(e) order by id) from order_events e where kind <> 'restored') <> b.ev then raise exception 'FAIL: history differs'; end if;
  if (select count(*) from order_events where kind = 'restored') <> 1 then raise exception 'FAIL: no restored entry'; end if;
  if (select jsonb_agg(to_jsonb(f)) from factory_sends f) <> b.fs then raise exception 'FAIL: factory sends differ'; end if;
  if (select jsonb_agg(jsonb_build_object('to_order',to_order,'to_order_item',to_order_item)) from stock_moves) <> b.mv then raise exception 'FAIL: warehouse link not back'; end if;
  if (select last from order_counters where branch_id='rital-damour') <> b.ctr then raise exception 'FAIL: counter moved'; end if;
  if (select restored_at is null from deleted_orders) then raise exception 'FAIL: archive not marked'; end if;
  raise notice 'ok: everything came back exactly';
end $$;

-- restoring twice is refused
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  begin perform restore_deleted_order((select id from deleted_orders)); raise exception 'FAIL: restored twice';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: no double restore (%)', sqlerrm; end;
end $$;
-- a new order still gets the next number normally
insert into orders (branch_id, client_name, title) values ('rital-damour','New','Bed');
select 'next number' t, order_no from orders where client_name='New';
reset role;
-- a factory with PDF records cannot be deleted
do $$ begin
  begin delete from factories where id in (select factory_id from factory_sends); raise exception 'FAIL: factory with PDFs deleted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: factory kept (%)', sqlerrm; end;
end $$;
