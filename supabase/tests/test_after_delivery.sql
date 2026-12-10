-- Local test of 0009. Run on a fresh database after ALL migrations.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','owner@x'),('00000000-0000-0000-0000-0000000000b1','ali@workers');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali Hassan','ali','worker',true,null);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','x');
insert into order_items (id, order_id, position, name) values
  ('33333333-3333-3333-3333-333333333331','11111111-1111-1111-1111-111111111111',1,'Salon'),
  ('33333333-3333-3333-3333-333333333332','11111111-1111-1111-1111-111111111111',2,'Table');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'both on' t, status from set_item_received('33333333-3333-3333-3333-333333333331', true);
select 'both on' t, status from set_item_received('33333333-3333-3333-3333-333333333332', true);
select 'delivered' t, status from mark_delivered('11111111-1111-1111-1111-111111111111');
-- broke on the way
select 'note on the table' t, report_item_issue('33333333-3333-3333-3333-333333333332', 'Leg broke on the truck');
select 'table OFF after delivery -> pending' t, status, delivered_at is null as cleared from set_item_received('33333333-3333-3333-3333-333333333332', false);
do $$ begin
  begin perform set_item_received('33333333-3333-3333-3333-333333333332', true); raise notice 'ok: can switch ON again (pending order)'; end;
end $$;
select 'back in stock' t, status from orders;
select 'delivered again' t, status from mark_delivered('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin perform undo_delivery('11111111-1111-1111-1111-111111111111', ' '); raise exception 'FAIL: undo without reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: undo needs a reason'; end;
  begin perform set_item_received('33333333-3333-3333-3333-333333333331', true); raise exception 'FAIL: ON after delivery';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: ON blocked on a delivered order'; end;
end $$;
select 'undo delivery -> in stock' t, status, delivered_at is null from undo_delivery('11111111-1111-1111-1111-111111111111', 'Client was not home');
select 'worker note' t, add_order_note('11111111-1111-1111-1111-111111111111', 'Client wants delivery after 5 PM');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'history' t, kind, note from order_events where order_id = '11111111-1111-1111-1111-111111111111' order by id;
