\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000b1','w@x'),
  ('00000000-0000-0000-0000-0000000000c1','a@x'),('00000000-0000-0000-0000-0000000000e1','e@x'),('00000000-0000-0000-0000-0000000000d1','s@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null),
  ('00000000-0000-0000-0000-0000000000c1','Sami','sami','accountant',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000d1','Sup','sup','supervisor',true,null);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ declare f uuid := (select id from factories order by sort limit 1); aid uuid; begin
  begin perform save_stock_arrival(null, null, 'rital-damour', null, '[{"name":"Bed"}]'); raise exception 'FAIL: no factory';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: factory required (%)', sqlerrm; end;
  begin perform save_stock_arrival(null, gen_random_uuid(), 'rital-damour', null, '[{"name":"Bed"}]'); raise exception 'FAIL: unknown factory';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: only existing factories'; end;
  begin perform save_stock_arrival(null, f, 'rital-damour', null, '[]'); raise exception 'FAIL: empty';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: products required'; end;
  begin perform save_stock_arrival(null, f, 'rital-damour', null, '[{"name":"  "}]'); raise exception 'FAIL: blank name';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: product name required'; end;
  begin perform save_stock_arrival(null, f, null, null, '[{"name":"Bed"}]'); raise exception 'FAIL: no payer';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: paid by required (%)', sqlerrm; end;
  begin perform save_stock_arrival(null, f, null, null, '[{"name":"Bed"}]', 'zahle'); raise exception 'FAIL: bad payer';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: only the 2 payers'; end;
  aid := save_stock_arrival(null, f, 'rital-damour', ' 2 pieces scratched ', '[{"name":"Bed Trend 160","qty":2,"color":"Black","photos":["arrivals/x/1.jpg"]},{"name":"Chair","qty":6}]', 'aramoun_zaatar');
  raise notice 'created %', (select arrival_no from stock_arrivals where id = aid);
end $$;
select 'worker sees' t, a.branch_id, a.arrival_no, a.notes, (select count(*) from stock_arrival_items i where i.arrival_id = a.id) items, (select sum(qty) from stock_arrival_items i where i.arrival_id = a.id) pieces from stock_arrivals a;
-- edit later: change qty, remove chair, add table (keeps the bed's id)
do $$ declare aid uuid := (select id from stock_arrivals limit 1); bed uuid := (select id from stock_arrival_items where name like 'Bed%'); begin
  perform save_stock_arrival(aid, (select factory_id from stock_arrivals where id = aid), 'rital-damour', null,
    jsonb_build_array(jsonb_build_object('id', bed, 'name', 'Bed Trend 160', 'qty', 3, 'photos', jsonb_build_array('arrivals/x/1.jpg')), jsonb_build_object('name', 'Table')));
end $$;
select 'after edit' t, string_agg(name || ' x' || qty, ', ' order by position) from stock_arrival_items;
select 'edited by worker' t, edited_by is not null from stock_arrivals;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'accountant reads' t, count(*) from stock_arrivals;
do $$ begin
  begin perform delete_stock_arrival((select id from stock_arrivals limit 1)); raise exception 'FAIL: accountant deleted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: accountant cannot change'; end;
  begin insert into stock_arrivals (factory_id) values (null); raise exception 'FAIL: direct insert';
  exception when insufficient_privilege then raise notice 'ok: no direct writes'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'Damour employee sees Damour arrival (1) + its items' t, count(*), (select count(*) from stock_arrival_items) from stock_arrivals;
do $$ begin
  begin perform save_stock_arrival(null, (select id from factories limit 1), 'rital-damour', null, '[{"name":"x"}]'); raise exception 'FAIL: employee wrote';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee blocked'; end;
end $$;
reset role; insert into auth.users values ('00000000-0000-0000-0000-0000000000e2','z@x') on conflict do nothing;
insert into profiles (id, full_name, username, role, active, branch_id) values ('00000000-0000-0000-0000-0000000000e2','Zeina','zeina','employee',true,'zaatar-beirut'); set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select 'Zaatar employee sees it too now (0028)' t, count(*), (select count(*) from stock_arrival_items) from stock_arrivals;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select 'supervisor sees' t, count(*) from stock_arrivals;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
-- 0029: paid by is kept, and editing without it (older app) keeps it
select 'paid by' t, paid_by from stock_arrivals order by received_at limit 1;
do $$ begin
  if (select paid_by from stock_arrivals order by received_at limit 1) <> 'aramoun_zaatar' then raise exception 'FAIL: paid_by lost'; end if;
end $$;
select delete_stock_arrival((select id from stock_arrivals limit 1));
select 'worker deleted, items gone' t, (select count(*) from stock_arrivals), (select count(*) from stock_arrival_items);

