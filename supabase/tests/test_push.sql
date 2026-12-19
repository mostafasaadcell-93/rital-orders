\set ON_ERROR_STOP 1
-- owner O, supervisor S, Damour employees R (Rana) + H (Hadi), Zaatar employee Z, worker W, accountant A, delivery D
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-00000000000b','s@x'),
  ('00000000-0000-0000-0000-0000000000e1','r@x'),('00000000-0000-0000-0000-0000000000e2','h@x'),('00000000-0000-0000-0000-0000000000e3','z@x'),
  ('00000000-0000-0000-0000-0000000000b1','w@x'),('00000000-0000-0000-0000-0000000000c1','a@x'),('00000000-0000-0000-0000-0000000000d1','d@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-00000000000b','Sup','sup','supervisor',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e2','Hadi','hadi','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e3','Zeina','zeina','employee',true,'zaatar-beirut'),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null),
  ('00000000-0000-0000-0000-0000000000c1','Acc','acc','accountant',true,null),
  ('00000000-0000-0000-0000-0000000000d1','Del','del','delivery',true,null);
create function pg_temp.who(n int) returns text language sql as $$
  select string_agg(p.full_name, ',' order by p.full_name) from net._calls c, jsonb_array_elements_text(c.body->'users') u join profiles p on p.id = u::uuid where c.id = n $$;
create function pg_temp.last() returns int language sql as $$ select coalesce(max(id), 0)::int from net._calls $$;

set role authenticated;
-- everyone turns notifications on (each saves its phone)
do $$ declare u text; begin
  foreach u in array array['a','b','e1','e2','e3','b1','c1','d1'] loop
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || lpad(u, 2, '0'), false);
  end loop; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a'; select save_push_token('web', 'https://push/owner', '{"p256dh":"x","auth":"y"}', 'ar', 'ios');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b'; select save_push_token('expo', 'ExponentPushToken[sup]');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1'; select save_push_token('expo', 'ExponentPushToken[rana]');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2'; select save_push_token('web', 'https://push/hadi', '{"p256dh":"x","auth":"y"}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3'; select save_push_token('web', 'https://push/zeina', '{"p256dh":"x","auth":"y"}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1'; select save_push_token('expo', 'ExponentPushToken[ali]');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1'; select save_push_token('web', 'https://push/acc', '{"p256dh":"x","auth":"y"}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1'; select save_push_token('expo', 'ExponentPushToken[del]');
select 'my tokens (delivery sees only own)' t, count(*) from push_tokens;

-- 🆕 Rana creates an order in Damour
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','Sofa');
reset role;
select 'new order ->' t, pg_temp.who(pg_temp.last()), (select body->>'kind' from net._calls order by id desc limit 1) kind;
do $$ begin
  if pg_temp.who(pg_temp.last()) <> 'Acc,Ali,Hadi,Owner,Sup' then raise exception 'FAIL: new order went to %', pg_temp.who(pg_temp.last()); end if;
  if (select headers->>'x-push-secret' from net._calls order by id desc limit 1) <> 'test-secret' then raise exception 'FAIL: secret'; end if;
end $$;

-- ✏️ Rana asks for permission -> owner + supervisor
update orders set created_at = now() - interval '2 hours';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select request_edit_access('11111111-1111-1111-1111-111111111111', 'price') > 0;
reset role;
select 'request ->' t, pg_temp.who(pg_temp.last()), (select body->'data'->>'who' from net._calls order by id desc limit 1) who;
do $$ begin if pg_temp.who(pg_temp.last()) <> 'Owner,Sup' then raise exception 'FAIL: request went to %', pg_temp.who(pg_temp.last()); end if; end $$;

-- the supervisor answers -> only Rana
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select decide_edit_access((select id from edit_access limit 1), true);
reset role;
select 'answer ->' t, pg_temp.who(pg_temp.last()), (select body->'data'->>'granted' from net._calls order by id desc limit 1) granted;
do $$ begin if pg_temp.who(pg_temp.last()) <> 'Rana' then raise exception 'FAIL: answer went to %', pg_temp.who(pg_temp.last()); end if; end $$;

-- 📥 the worker records an arrival -> owner + supervisor (not himself)
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select save_stock_arrival(null, (select id from factories order by sort limit 1), null, null, '[{"name":"Sofa\nGrey","qty":3}]', 'damour') is not null;
reset role;
select 'arrival ->' t, pg_temp.who(pg_temp.last());
do $$ begin if pg_temp.who(pg_temp.last()) <> 'Owner,Sup' then raise exception 'FAIL: arrival went to %', pg_temp.who(pg_temp.last()); end if; end $$;

-- ➡️ he sends 1 to Zaatar showroom -> Zaatar employees
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select send_stock((select id from stock_arrival_items limit 1), 1, 'showroom', 'zaatar-beirut', null, null, false, null) > 0;
reset role;
select 'showroom ->' t, pg_temp.who(pg_temp.last()), (select body->'data'->>'item' from net._calls order by id desc limit 1) item;
do $$ begin if pg_temp.who(pg_temp.last()) <> 'Zeina' then raise exception 'FAIL: showroom went to %', pg_temp.who(pg_temp.last()); end if; end $$;

-- ➡️ 1 to Rana's client order -> Damour employees + the seller (Rana) ; then it's all received -> in stock -> delivery + seller
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select send_stock((select id from stock_arrival_items limit 1), 1, 'client', null, '11111111-1111-1111-1111-111111111111', null, true, null) > 0;
reset role;
select 'client + status' t, c.id, c.body->>'kind' kind, pg_temp.who(c.id::int) from net._calls c order by id desc limit 2;
do $$ begin
  if not exists (select 1 from net._calls where body->>'kind' = 'stock_client' and pg_temp.who(id::int) = 'Hadi,Rana') then raise exception 'FAIL: stock_client'; end if;
  if not exists (select 1 from net._calls where body->>'kind' = 'in_stock' and pg_temp.who(id::int) = 'Del,Rana') then raise exception 'FAIL: in_stock'; end if;
end $$;

-- ✅ delivered by the delivery supervisor -> the seller only
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update orders set status = 'delivered';
reset role;
select 'delivered ->' t, pg_temp.who(pg_temp.last());
do $$ begin if pg_temp.who(pg_temp.last()) <> 'Rana' then raise exception 'FAIL: delivered went to %', pg_temp.who(pg_temp.last()); end if; end $$;

-- people with no phone saved get nothing; no secret = nothing sent, and the action still works
delete from push_tokens;
create temp table cb as select count(*) n from net._calls; grant select on cb to authenticated;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (branch_id, client_name, title) values ('rital-damour','X','Y');
reset role;
do $$ begin if (select count(*) from net._calls) <> (select n from cb) then raise exception 'FAIL: sent with no phones'; end if; end $$;
delete from vault.decrypted_secrets;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select save_push_token('web', 'https://push/rana2', '{}');
insert into orders (branch_id, client_name, title) values ('rital-damour','X2','Y2');
select 'order saved without secret' t, count(*) from orders where client_name = 'X2';
-- a phone that changes user moves to the new user; remove works
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select save_push_token('web', 'https://push/rana2', '{}');
reset role;
do $$ begin if (select user_id from push_tokens where token = 'https://push/rana2') <> '00000000-0000-0000-0000-0000000000e2' then raise exception 'FAIL: token not moved'; end if; end $$;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select remove_push_token('https://push/rana2');
reset role;
do $$ begin if exists (select 1 from push_tokens) then raise exception 'FAIL: not removed'; end if; raise notice 'ok: all push rules'; end $$;

-- 🔀 a move request reaches owner + supervisor with both branch names
reset role;
insert into vault.decrypted_secrets values ('push_secret', 'test-secret') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select save_push_token('web', 'https://push/rana3', '{"p256dh":"x","auth":"y"}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a'; select save_push_token('web', 'https://push/owner2', '{"p256dh":"x","auth":"y"}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select request_branch_move((select id from orders where client_name = 'X' limit 1), 'zaatar-beirut') > 0;
reset role;
select 'move request ->' t, pg_temp.who(pg_temp.last()), (select body->'data'->>'from' || ' > ' || (body->'data'->>'to') from net._calls order by id desc limit 1) route;
do $$ begin
  if (select body->'data'->>'access' from net._calls order by id desc limit 1) <> 'branch' then raise exception 'FAIL: move request push'; end if;
  if (select body->'data'->>'to' from net._calls order by id desc limit 1) <> 'Zaatar Beirut' then raise exception 'FAIL: to branch'; end if;
  raise notice 'ok: move request push';
end $$;
