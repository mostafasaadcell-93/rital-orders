\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000c1','acc@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000c1','Sami','sami','accountant',true,null);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','x');
insert into order_items (id, order_id, name, factory_id) values ('33333333-3333-3333-3333-333333333331','11111111-1111-1111-1111-111111111111','Salon',(select id from factories limit 1));
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'accountant reads history (>0)' t, count(*) from order_events;
select 'reads factory names (>0)' t, count(*) from factories;
select 'item + factory join' t, i.name, f.name from order_items i join factories f on f.id = i.factory_id;
do $$ begin
  begin perform set_item_received('33333333-3333-3333-3333-333333333331', true); raise exception 'FAIL: accountant switched a product';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot switch products'; end;
  begin perform report_item_issue('33333333-3333-3333-3333-333333333331', 'x'); raise exception 'FAIL: accountant reported';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot report problems'; end;
  begin perform add_order_note('11111111-1111-1111-1111-111111111111', 'x'); raise exception 'FAIL: accountant wrote a note';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot write notes'; end;
  begin insert into order_events (order_id, kind) values ('11111111-1111-1111-1111-111111111111','x'); raise exception 'FAIL: accountant wrote history';
  exception when insufficient_privilege then raise notice 'ok: cannot write history'; end;
  begin perform clear_item_issue('33333333-3333-3333-3333-333333333331'); raise exception 'FAIL: accountant cleared a problem';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot clear problems'; end;
  begin perform set_order_driver('11111111-1111-1111-1111-111111111111', null); raise exception 'FAIL: accountant changed the driver';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot change drivers'; end;
  begin perform undo_delivery('11111111-1111-1111-1111-111111111111', 'x'); raise exception 'FAIL: accountant undid a delivery';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: cannot undo deliveries'; end;
  update factories set name = 'X'; if found then raise exception 'FAIL: accountant renamed a factory'; end if;
  raise notice 'ok: still look only';
end $$;

-- the fixed checks: a plain "no" for her, still "yes" for the right people
select 'accountant manage/read (f, f)' t, can_manage_branch('rital-damour'), can_read_branch('rital-damour');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'owner manage/read (t, t)' t, can_manage_branch('rital-damour'), can_read_branch('rital-damour');
