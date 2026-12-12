-- Local test of 0011. Run on a fresh database after ALL migrations.
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000e1','dana@x'),('00000000-0000-0000-0000-0000000000e2','zein@x'),('00000000-0000-0000-0000-0000000000b1','ali@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Dana','dana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e2','Zein','zein','employee',true,'zaatar-beirut'),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','x');
-- since 0023: employees no longer add or choose drivers (owner / supervisor / delivery supervisor do)
do $$ begin
  begin insert into drivers (name) values ('Sneaky'); raise exception 'FAIL: employee added a driver';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee cannot add drivers'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into drivers (id, name, phone) values ('dddddddd-dddd-dddd-dddd-dddddddddd01','Ahmad Driver','+961 70 000000');
select 'owner added a driver' t, count(*) from drivers;
select 'owner sets driver' t, set_order_driver('11111111-1111-1111-1111-111111111111','dddddddd-dddd-dddd-dddd-dddddddddd01');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  begin perform set_order_driver('11111111-1111-1111-1111-111111111111', null); raise exception 'FAIL: employee changed the driver';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee cannot choose drivers'; end;
end $$;
select 'employee still sees the driver' t, count(*) from drivers;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  begin insert into drivers (name) values ('ahmad driver '); raise exception 'FAIL: duplicate driver';
  exception when unique_violation then raise notice 'ok: same driver name twice refused'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  update drivers set name = 'Hacked'; if found then raise exception 'FAIL: employee edited a driver'; end if; raise notice 'ok: employee cannot edit drivers';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
do $$ begin
  begin perform set_order_driver('11111111-1111-1111-1111-111111111111', null); raise exception 'FAIL: other branch changed the driver';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: other branch cannot touch it'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'worker sees drivers (0 = hidden)' t, count(*) from drivers;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'owner removes driver' t, set_order_driver('11111111-1111-1111-1111-111111111111', null);
select 'history' t, kind, note from order_events where order_id = '11111111-1111-1111-1111-111111111111' order by id;
select 'driver history query' t, count(*) from orders where driver_id = 'dddddddd-dddd-dddd-dddd-dddddddddd01';
