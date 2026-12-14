\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000e1','e@x'),
  ('00000000-0000-0000-0000-0000000000e2','e2@x'),('00000000-0000-0000-0000-0000000000d1','s@x'),('00000000-0000-0000-0000-0000000000b1','w@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e2','Hadi','hadi','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000d1','Sup','sup','supervisor',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null);
set role authenticated;

-- Rana creates an order (tries to fake the date + creator: ignored)
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (id, branch_id, client_name, title, created_at, created_by)
values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','Sofa','2030-01-01','00000000-0000-0000-0000-0000000000e2');
insert into order_items (id, order_id, name) values ('33333333-3333-3333-3333-333333333331','11111111-1111-1111-1111-111111111111','Sofa');
insert into order_private (order_id, item_prices, deposit) values ('11111111-1111-1111-1111-111111111111','{"33333333-3333-3333-3333-333333333331": 1000}', 200);
select 'creator forced to Rana, date forced to now' t, created_by = auth.uid(), created_at > now() - interval '1 minute' from orders;
select 'level in the first 30 min = details' t, edit_level('11111111-1111-1111-1111-111111111111');

-- within 30 min: details yes, money no
update orders set client_name = 'Abed Saad' where id = '11111111-1111-1111-1111-111111111111';
insert into order_items (id, order_id, name) values ('33333333-3333-3333-3333-333333333332','11111111-1111-1111-1111-111111111111','Table');
update order_private set client_address = 'Damour', item_prices = item_prices || '{"33333333-3333-3333-3333-333333333332": 0}' where order_id = '11111111-1111-1111-1111-111111111111';
select 'details edited, new product at $0 ok' t, (select client_name from orders), (select client_address from order_private);
do $$ begin
  begin update order_private set deposit = 500; raise exception 'FAIL: deposit changed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: deposit locked (%)', sqlerrm; end;
  begin update order_private set item_prices = '{"33333333-3333-3333-3333-333333333331": 1, "33333333-3333-3333-3333-333333333332": 0}'; raise exception 'FAIL: price changed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: price locked'; end;
  begin update order_private set item_prices = '{"33333333-3333-3333-3333-333333333332": 900}'; raise exception 'FAIL: new price set';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: pricing a new product locked'; end;
  begin update order_private set item_prices = '{"33333333-3333-3333-3333-333333333332": 0}'; raise exception 'FAIL: price dropped';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: dropping a price locked'; end;
  -- since 0030 recording a payment needs no permission (any employee of the branch); changing one does
  insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111111', 50);
  begin update order_payments set amount = 60; raise exception 'FAIL: payment changed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: changing a payment locked'; end;
  delete from order_payments where false;
  begin delete from order_private; raise exception 'FAIL: private deleted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot delete the money row'; end;
end $$;

-- Hadi (same branch) cannot touch Rana's order, not even ask
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select 'Hadi level = none' t, edit_level('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin update orders set client_name = 'x'; raise exception 'FAIL: Hadi edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: Hadi cannot edit (%)', sqlerrm; end;
  begin delete from order_items where name = 'Table'; raise exception 'FAIL: Hadi removed a product';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: Hadi cannot remove products'; end;
  begin perform request_edit_access('11111111-1111-1111-1111-111111111111'); raise exception 'FAIL: Hadi asked';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: Hadi cannot ask (%)', sqlerrm; end;
end $$;
-- (drivers: since 0023 only owner / supervisor / delivery supervisor choose them)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into drivers (id, name) values ('22222222-2222-2222-2222-222222222222','Ahmad');
select set_order_driver('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222');
select 'owner set the driver' t, (select count(*) from orders where driver_id is not null);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';

-- 40 minutes later
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a'; reset role; update orders set created_at = now() - interval '40 minutes'; set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'after 30 min level = none' t, edit_level('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin update orders set title = 'x'; raise exception 'FAIL: edited after 30 min';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: details locked after 30 min'; end;
  begin update order_items set color = 'red'; raise exception 'FAIL: item edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: products locked'; end;
  begin update order_private set client_phone = '1'; raise exception 'FAIL: phone edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: client phone locked'; end;
end $$;
-- still free: notes (drivers are not the employee's job anymore since 0023)
select add_order_note('11111111-1111-1111-1111-111111111111', 'still free');
-- the same unchanged save (what the app sends) passes quietly
update orders set client_name = client_name;
update order_private set deposit = deposit, item_prices = item_prices;
select 'unchanged save ok' t;

-- ask for access (twice = one request)
select 'ask' t, request_edit_access('11111111-1111-1111-1111-111111111111') = request_edit_access('11111111-1111-1111-1111-111111111111') same_request;
select 'state pending' t, edit_state('11111111-1111-1111-1111-111111111111') ->> 'level', (edit_state('11111111-1111-1111-1111-111111111111') ->> 'pending_at') is not null;
do $$ begin
  begin perform decide_edit_access(1, true); raise exception 'FAIL: employee gave herself access';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot give herself access'; end;
  begin insert into edit_access (order_id) values ('11111111-1111-1111-1111-111111111111'); raise exception 'FAIL: direct insert';
  exception when insufficient_privilege then raise notice 'ok: no direct insert'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select 'Hadi sees 0 requests' t, count(*) from edit_access;

-- the supervisor gives it; the owner's answer comes too late
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select 'supervisor sees 1 pending' t, count(*) from edit_access where status = 'pending';
select 'supervisor gives' t, decide_edit_access(1, true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'owner too late' t, decide_edit_access(1, false);

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'with access level = all' t, edit_level('11111111-1111-1111-1111-111111111111'), edit_state('11111111-1111-1111-1111-111111111111') ->> 'granted_by';
update order_private set deposit = 300, item_prices = item_prices || '{"33333333-3333-3333-3333-333333333332": 450}';
insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111111', 100);
update orders set title = 'Sofa + Table';
select 'money edited with access' t, (select deposit from order_private), (select count(*) from order_payments);

-- access runs out
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a'; reset role; update edit_access set until = now() - interval '1 second'; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'access over = none' t, edit_level('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin update order_private set deposit = 1; raise exception 'FAIL: after access';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: locked again'; end;
end $$;

-- refused
select request_edit_access('11111111-1111-1111-1111-111111111111');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'owner refuses' t, decide_edit_access((select id from edit_access where status = 'pending'), false);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'refused state' t, edit_state('11111111-1111-1111-1111-111111111111') ->> 'level', (edit_state('11111111-1111-1111-1111-111111111111') ->> 'refused_at') is not null;

-- the worker and the owner are not touched by any of this
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select set_item_received('33333333-3333-3333-3333-333333333331', true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update order_private set deposit = 999; update orders set title = 'Owner edit';
select 'worker + owner untouched' t, (select received_at is not null from order_items where name = 'Sofa'), (select deposit from order_private);
