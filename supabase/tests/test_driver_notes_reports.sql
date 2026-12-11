\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000c1','acc@x'),
  ('00000000-0000-0000-0000-0000000000b1','w@x'),('00000000-0000-0000-0000-0000000000e1','e@x'),('00000000-0000-0000-0000-0000000000e2','e2@x'),
  ('00000000-0000-0000-0000-0000000000d1','s@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000c1','Sami','sami','accountant',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e2','Zeina','zeina','employee',true,'zaatar-beirut'),
  ('00000000-0000-0000-0000-0000000000d1','Sup','sup','supervisor',true,null);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','x');
insert into drivers (id, name, phone) values ('22222222-2222-2222-2222-222222222222','Ahmad','03 123456');
select set_order_driver('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222');

-- the worker reports about the driver (private)
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'worker sees the driver (Ahmad)' t, d.name from orders o join drivers d on d.id = o.driver_id;
select 'driver report id' t, send_report('  Came 2 hours late, scratched the table  ', '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111');
select 'worker sees his report' t, count(*), max(body) from staff_reports;
do $$ begin
  begin perform send_report('x'); raise exception 'FAIL: worker sent a general report';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: worker cannot send general reports'; end;
  begin perform send_report('   ', '22222222-2222-2222-2222-222222222222'); raise exception 'FAIL: empty';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: empty refused'; end;
  update drivers set name = 'X'; if found then raise exception 'FAIL: worker renamed a driver'; end if;
  raise notice 'ok: worker cannot edit drivers';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'employee of that branch sees 0 reports + no history line' t, (select count(*) from staff_reports), (select count(*) from order_events where kind='for_driver');
do $$ begin
  begin perform send_report('x', '22222222-2222-2222-2222-222222222222'); raise exception 'FAIL: employee reported driver';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee cannot report drivers'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'accountant sees driver name, 0 driver reports' t, (select name from drivers), (select count(*) from staff_reports);
do $$ begin
  begin perform send_report('x', '22222222-2222-2222-2222-222222222222'); raise exception 'FAIL: accountant reported driver';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: accountant cannot report drivers'; end;
  update drivers set name = 'X'; if found then raise exception 'FAIL: accountant renamed a driver'; end if;
end $$;

-- reports
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'report id' t, send_report('Payment of RD-0002 missing in the book');
select 'accountant sees only her own (1), not seen' t, count(*), bool_and(seen_at is null) from staff_reports;
do $$ begin
  begin perform mark_reports_seen(); raise exception 'FAIL: accountant marked seen';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: accountant cannot mark seen'; end;
  begin insert into staff_reports (body) values ('x'); raise exception 'FAIL: direct insert';
  exception when insufficient_privilege then raise notice 'ok: no direct insert'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'worker sees only his own (1)' t, count(*) from staff_reports;
do $$ begin
  begin perform send_report('x'); raise exception 'FAIL: worker sent a report';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: worker cannot send reports'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'employee sees 0 reports' t, count(*) from staff_reports;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select 'supervisor sees both (2), driver report linked' t, count(*), count(driver_id), count(order_id) from staff_reports;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select mark_reports_seen();
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'accountant sees it was seen' t, bool_and(seen_at is not null) from staff_reports;
