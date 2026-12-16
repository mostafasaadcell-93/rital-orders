\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000b1','w@x'),
  ('00000000-0000-0000-0000-0000000000e1','e@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select save_stock_arrival(null, (select id from factories order by sort limit 1), null, null, '[{"name":"Chair","qty":10}]', 'damour') is not null as saved;

-- worker sends 3 to Gallery Taha Kassem, 2 to Gallery Asia
select send_stock((select id from stock_arrival_items where name='Chair'), 3, 'gallery', 'taha_kassem', null, null, false, 'cash') > 0 as taha;
select send_stock((select id from stock_arrival_items where name='Chair'), 2, 'gallery', 'asia', null, null, false, null) > 0 as asia;
select 'left after galleries' t, left_qty from stock_available where name='Chair';
select 'moves' t, string_agg(kind || ':' || coalesce(to_place,'-') || ':' || coalesce(to_branch,'-') || ':' || qty, ', ' order by id) from stock_moves;
do $$ begin
  if (select left_qty from stock_available where name='Chair') <> 5 then raise exception 'FAIL: left should be 5'; end if;
  begin perform send_stock((select id from stock_arrival_items where name='Chair'), 1, 'gallery', 'nowhere', null, null, false, null);
    raise exception 'FAIL: unknown gallery';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: unknown gallery refused (%)', sqlerrm; end;
  begin perform send_stock((select id from stock_arrival_items where name='Chair'), 9, 'gallery', 'asia', null, null, false, null);
    raise exception 'FAIL: more than left';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: only what is left (%)', sqlerrm; end;
end $$;

-- employees cannot send to galleries, but still to their own showroom
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  begin perform send_stock((select id from stock_arrival_items where name='Chair'), 1, 'gallery', 'asia', null, null, false, null);
    raise exception 'FAIL: employee sent to a gallery';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: employee no galleries (%)', sqlerrm; end;
end $$;
select send_stock((select id from stock_arrival_items where name='Chair'), 1, 'showroom', 'rital-damour', null, null, false, null) > 0 as showroom_still_ok;

-- owner undoes the Asia move: pieces come back
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select undo_stock_move((select id from stock_moves where to_place='asia'));
do $$ begin
  if (select left_qty from stock_available where name='Chair') <> 6 then raise exception 'FAIL: undo should give back 2'; end if;
  raise notice 'ok: gallery undo works';
end $$;
reset role;
do $$ begin
  begin insert into stock_moves (arrival_item_id, qty, kind, to_branch) values ((select id from stock_arrival_items limit 1), 1, 'gallery', 'rital-damour');
    raise exception 'FAIL: gallery move with a branch';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: shape check'; end;
end $$;
