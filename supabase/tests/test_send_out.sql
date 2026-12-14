\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000b1','w@x'),
  ('00000000-0000-0000-0000-0000000000c1','a@x'),('00000000-0000-0000-0000-0000000000e1','e@x'),('00000000-0000-0000-0000-0000000000e2','z@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null),
  ('00000000-0000-0000-0000-0000000000c1','Sami','sami','accountant',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e2','Zeina','zeina','employee',true,'zaatar-beirut');
set role authenticated;

-- worker records 10 chairs + 1 bed, no branch
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select save_stock_arrival(null, (select id from factories order by sort limit 1), null, null,
  '[{"name":"Chair","qty":10},{"name":"Bed","qty":1}]', 'damour') is not null as saved;
select 'available' t, string_agg(name || ' ' || left_qty, ', ' order by name) from stock_available;

-- Rana (Damour) has an old order with 2 products, created 2 hours ago (30 min lock passed)
reset role;
insert into orders (id, branch_id, client_name, title, created_by, created_at) values
  ('11111111-1111-1111-1111-111111111111','rital-damour','Khalil','Chairs + bed','00000000-0000-0000-0000-0000000000e1', now() - interval '2 hours'),
  ('22222222-2222-2222-2222-222222222222','zaatar-beirut','Karim','Table','00000000-0000-0000-0000-0000000000e2', now());
insert into order_items (id, order_id, name, qty, position) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1','11111111-1111-1111-1111-111111111111','Chairs',6,0),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2','11111111-1111-1111-1111-111111111111','Sofa',1,1);
set role authenticated;

-- 1) Rana sends 4 chairs to her showroom
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select send_stock((select id from stock_arrival_items where name='Chair'), 4, 'showroom', 'rital-damour', null, null, false, null) > 0 as sent_showroom;
do $$ begin
  begin perform send_stock((select id from stock_arrival_items where name='Chair'), 1, 'showroom', 'zaatar-beirut', null, null, false, null);
    raise exception 'FAIL: employee sent to another branch';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: own branch only (%)', sqlerrm; end;
  begin perform send_stock((select id from stock_arrival_items where name='Chair'), 7, 'showroom', 'rital-damour', null, null, false, null);
    raise exception 'FAIL: sent more than left';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: only what is left (%)', sqlerrm; end;
  begin perform send_stock((select id from stock_arrival_items where name='Chair'), 1, 'client', null, '22222222-2222-2222-2222-222222222222', null, true, null);
    raise exception 'FAIL: employee sent to another branch order';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: own branch orders only'; end;
end $$;

-- 2) Rana sends the other 6 chairs to Khalil's order, as its "Chairs" product (her order is locked: still allowed)
select send_stock((select id from stock_arrival_items where name='Chair'), 6, 'client', null, '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', false, null) > 0 as sent_client;
select 'chairs ticked, order still pending (sofa missing)' t, (select received_at is not null from order_items where name='Chairs'), status from orders where client_name='Khalil';
select 'chairs left' t, left_qty from stock_available where name='Chair';

-- 3) worker adds the bed to the order as a NEW product -> all received -> 📦 in stock... sofa still missing, so pending
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select send_stock((select id from stock_arrival_items where name='Bed'), 1, 'client', null, '11111111-1111-1111-1111-111111111111', null, true, 'ok') > 0;
select 'order products' t, string_agg(name || case when received_at is null then ' ⏳' else ' ✅' end, ', ' order by position), (select status from orders where client_name='Khalil') from order_items where order_id='11111111-1111-1111-1111-111111111111';

-- 4) undo the bed: the added product is removed again, back to the warehouse
select undo_stock_move((select id from stock_moves where added));
select 'after undo' t, (select count(*) from order_items where order_id='11111111-1111-1111-1111-111111111111') products,
  (select left_qty from stock_available where name='Bed') bed_left, (select undone_at is not null from stock_moves where added) kept_as_undone;

-- employees and the accountant cannot undo
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  begin perform undo_stock_move((select min(id) from stock_moves)); raise exception 'FAIL: employee undid';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee cannot undo'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'accountant sees moves' t, count(*) from stock_moves;
do $$ begin
  begin perform send_stock((select id from stock_arrival_items where name='Bed'), 1, 'showroom', 'rital-damour', null, null, false, null); raise exception 'FAIL: accountant sent';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: accountant look only'; end;
end $$;

-- 5) the worker cannot lower chairs below what was sent, nor remove them / delete the arrival
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ declare aid uuid := (select id from stock_arrivals limit 1); ch uuid := (select id from stock_arrival_items where name='Chair'); bd uuid := (select id from stock_arrival_items where name='Bed'); begin
  begin perform save_stock_arrival(aid, (select factory_id from stock_arrivals where id = aid), null, null,
      jsonb_build_array(jsonb_build_object('id', ch, 'name', 'Chair', 'qty', 5), jsonb_build_object('id', bd, 'name', 'Bed')));
    raise exception 'FAIL: qty below sent';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: qty >= sent (%)', sqlerrm; end;
  begin perform save_stock_arrival(aid, (select factory_id from stock_arrivals where id = aid), null, null, jsonb_build_array(jsonb_build_object('id', bd, 'name', 'Bed')));
    raise exception 'FAIL: removed a sent product';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: sent product stays (%)', sqlerrm; end;
  begin perform delete_stock_arrival(aid); raise exception 'FAIL: deleted arrival with moves';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: arrival kept (%)', sqlerrm; end;
end $$;

-- 6) Option A backfill: an arrival saved the old way (with a branch) counts as sent there
reset role;
insert into stock_arrivals (id, factory_id, branch_id) values ('99999999-9999-9999-9999-999999999999', (select id from factories limit 1), 'rital-aramoun');
insert into stock_arrival_items (arrival_id, name, qty) values ('99999999-9999-9999-9999-999999999999', 'Old lamp', 2);
insert into public.stock_moves (arrival_item_id, qty, kind, to_branch, note, by_user, at)
select i.id, i.qty, 'showroom', a.branch_id, 'Branch chosen when it arrived', a.received_by, a.received_at
  from public.stock_arrival_items i join public.stock_arrivals a on a.id = i.arrival_id
 where a.branch_id is not null and not exists (select 1 from public.stock_moves m where m.arrival_item_id = i.id);
select 'old lamp left' t, left_qty from stock_available where name='Old lamp';
do $$ begin if (select left_qty from stock_available where name='Old lamp') <> 0 then raise exception 'FAIL: backfill'; end if; end $$;
