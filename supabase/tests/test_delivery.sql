\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000e1','e@x'),
  ('00000000-0000-0000-0000-0000000000f1','d@x'),('00000000-0000-0000-0000-0000000000d1','s@x'),('00000000-0000-0000-0000-0000000000b1','w@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000f1','Karim','karim','delivery',true,null),
  ('00000000-0000-0000-0000-0000000000d1','Sup','sup','supervisor',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null);
insert into orders (id, branch_id, client_name, title) values
  ('11111111-1111-1111-1111-111111111111','rital-damour','Mona','Sofa'),('11111111-1111-1111-1111-111111111112','zaatar-beirut','Karim A','Bed');
insert into order_items (order_id, name) values ('11111111-1111-1111-1111-111111111111','Sofa'),('11111111-1111-1111-1111-111111111112','Bed');
insert into order_private (order_id, client_phone, client_address, item_prices, deposit) values
  ('11111111-1111-1111-1111-111111111111','03 111 222','Damour main road','{"x": 900}', 300),
  ('11111111-1111-1111-1111-111111111112','71 333 444','Hamra','{"x": 500}', 100);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select 'delivery: sees orders of all branches + items' t, (select count(*) from orders), (select count(*) from order_items);
select 'delivery: NO prices/money' t, (select count(*) from order_private), (select count(*) from order_payments);
select 'delivery: address + phone only' t, string_agg(client_address || ' ' || client_phone, ' / ') from delivery_info(array['11111111-1111-1111-1111-111111111111','11111111-1111-1111-1111-111111111112']::uuid[]);
insert into drivers (id, name) values ('22222222-2222-2222-2222-222222222222','Ahmad');
select set_order_driver('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222');
select set_order_driver('11111111-1111-1111-1111-111111111112','22222222-2222-2222-2222-222222222222');
select 'delivery set driver on both branches' t, count(*) from orders where driver_id is not null;
do $$ begin
  update orders set client_name = 'x'; if found then raise exception 'FAIL: delivery edited an order'; end if;
  begin perform add_order_note('11111111-1111-1111-1111-111111111111','x'); raise exception 'FAIL: delivery wrote note';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update drivers set name = 'X'; if found then raise exception 'FAIL: delivery renamed driver'; end if;
  raise notice 'ok: delivery cannot edit orders / drivers';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  begin perform set_order_driver('11111111-1111-1111-1111-111111111111', null); raise exception 'FAIL: employee changed driver';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee cannot choose drivers anymore'; end;
  begin insert into drivers (name) values ('Sneaky'); raise exception 'FAIL: employee added a driver';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee cannot add drivers'; end;
end $$;
select 'employee still sees the driver name' t, d.name from orders o join drivers d on d.id = o.driver_id where o.branch_id = 'rital-damour';
select 'employee: no delivery_info' t, count(*) from delivery_info(array['11111111-1111-1111-1111-111111111111']::uuid[]);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select set_order_driver('11111111-1111-1111-1111-111111111111', null);
select 'supervisor (emergency) removed it' t, count(*) from orders where driver_id is null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin
  begin perform set_order_driver('11111111-1111-1111-1111-111111111111', null); raise exception 'FAIL: worker';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: worker cannot'; end;
end $$;
select 'history has driver lines' t, count(*) from order_events where kind in ('driver_set','driver_removed');
