\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-00000000000b','s@x'),
  ('00000000-0000-0000-0000-0000000000e1','r@x'),('00000000-0000-0000-0000-0000000000e3','z@x'),('00000000-0000-0000-0000-0000000000b1','w@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-00000000000b','Sup','sup','supervisor',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e3','Rana Z','ranaz','employee',true,'zaatar-beirut'),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null);
set role authenticated;

-- Rana (Zaatar account) makes an order there by mistake, with a deposit, a payment and a warehouse send-out
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','zaatar-beirut','Abed','Sofa');
insert into order_items (id, order_id, position, name, qty) values ('33333333-3333-3333-3333-333333333331','11111111-1111-1111-1111-111111111111',0,'Sofa',1);
insert into order_private (order_id, total, deposit, payment_method) values ('11111111-1111-1111-1111-111111111111', 1000, 200, 'Cash');
insert into order_payments (order_id, amount, method) values ('11111111-1111-1111-1111-111111111111', 100, 'Whish');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select save_stock_arrival(null, (select id from factories order by sort limit 1), null, null, '[{"name":"Sofa","qty":2}]', 'damour') is not null;
select send_stock((select id from stock_arrival_items limit 1), 1, 'client', null, '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333331', false, null) > 0;
reset role;
update orders set created_at = '2026-12-01 10:00+00';
select 'before' t, order_no, branch_id, created_at from orders;

-- the worker can't ask; Damour's Rana can't ask for a Zaatar order; the same branch is refused
set role authenticated;
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
  begin perform request_branch_move('11111111-1111-1111-1111-111111111111', 'rital-damour'); raise exception 'FAIL: worker asked';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: worker cannot ask (%)', sqlerrm; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
  begin perform request_branch_move('11111111-1111-1111-1111-111111111111', 'rital-damour'); raise exception 'FAIL: other branch asked';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: other branch cannot ask (%)', sqlerrm; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e3', false);
  begin perform request_branch_move('11111111-1111-1111-1111-111111111111', 'zaatar-beirut'); raise exception 'FAIL: same branch';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: same branch refused (%)', sqlerrm; end;
  begin perform move_order_branch('11111111-1111-1111-1111-111111111111', 'rital-damour'); raise exception 'FAIL: employee moved directly';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee cannot move directly (%)', sqlerrm; end;
end $$;

-- Rana Z asks (first Aramoun by mistake, then Damour: one request, changed)
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select request_branch_move('11111111-1111-1111-1111-111111111111', 'rital-aramoun') as req1;
select request_branch_move('11111111-1111-1111-1111-111111111111', 'rital-damour') as req2;
select 'my request' t, my_branch_move('11111111-1111-1111-1111-111111111111');
reset role;
do $$ begin
  if (select count(*) from edit_access where kind = 'branch') <> 1 then raise exception 'FAIL: two requests'; end if;
  if (select from_branch || '>' || to_branch from edit_access) <> 'zaatar-beirut>rital-damour' then raise exception 'FAIL: request branches'; end if;
  if (select branch_id from orders) <> 'zaatar-beirut' then raise exception 'FAIL: moved before approval'; end if;
  -- it does not open editing
  if exists (select 1 from edit_access where kind = 'branch' and until is not null) then raise exception 'FAIL: until'; end if;
end $$;

-- the supervisor gives it -> the order moves now
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select decide_edit_access((select id from edit_access where kind='branch'), true) as answer;
reset role;
select 'after' t, order_no, branch_id, created_at, (select note from order_events where kind='moved') moved_note from orders;
do $$ begin
  if (select branch_id from orders) <> 'rital-damour' then raise exception 'FAIL: not moved'; end if;
  if (select order_no from orders) not like 'RD-%' then raise exception 'FAIL: number'; end if;
  if (select created_at from orders) <> '2026-12-01 10:00+00' then raise exception 'FAIL: date changed'; end if;
  if (select count(*) from order_items) <> 1 or (select count(*) from order_payments) <> 1 or (select deposit from order_private) <> 200 then raise exception 'FAIL: content lost'; end if;
  if (select to_branch from stock_moves where kind='client') <> 'rital-damour' then raise exception 'FAIL: send-out branch'; end if;
  if (select status from edit_access where kind='branch') <> 'granted' then raise exception 'FAIL: status'; end if;
  if (select count(*) from edit_access where kind in ('all','order','price')) <> 0 then raise exception 'FAIL: opened editing'; end if;
  raise notice 'ok: moved with everything, same date';
end $$;
-- the Damour account now sees it in its branch; asking twice after answer is a new request; edit_level unaffected
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'damour sees' t, count(*) from orders;

-- owner moves directly (back to Zaatar), and a refused request does not move
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select move_order_branch('11111111-1111-1111-1111-111111111111', 'zaatar-beirut') as new_no;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select request_branch_move('11111111-1111-1111-1111-111111111111', 'rital-aramoun') > 0;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select decide_edit_access((select id from edit_access where kind='branch' and status='pending'), false) as refused;
reset role;
select 'final' t, order_no, branch_id, (select string_agg(note, ' | ' order by id) from order_events where kind='moved') history from orders;
do $$ begin
  if (select branch_id from orders) <> 'zaatar-beirut' then raise exception 'FAIL: refused request moved it'; end if;
  if (select count(*) from order_events where kind='moved') <> 2 then raise exception 'FAIL: history'; end if;
  raise notice 'ok: owner moves directly; refusing keeps it';
end $$;
