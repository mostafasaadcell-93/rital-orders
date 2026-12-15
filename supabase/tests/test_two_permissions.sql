\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000e1','e@x'),
  ('00000000-0000-0000-0000-0000000000e2','h@x'),('00000000-0000-0000-0000-0000000000e3','z@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e2','Hadi','hadi','employee',true,'rital-damour'),
  ('00000000-0000-0000-0000-0000000000e3','Zeina','zeina','employee',true,'zaatar-beirut');
set role authenticated;

-- Rana's order, 2 hours old: everything closed
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','Sofa');
insert into order_items (id, order_id, name) values ('33333333-3333-3333-3333-333333333331','11111111-1111-1111-1111-111111111111','Sofa');
insert into order_private (order_id, total, deposit) values ('11111111-1111-1111-1111-111111111111', 1000, 200);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a'; reset role; update orders set created_at = now() - interval '2 hours'; set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'closed' t, edit_level('11111111-1111-1111-1111-111111111111');
do $$ begin if edit_level('11111111-1111-1111-1111-111111111111') <> 'none' then raise exception 'FAIL: not closed'; end if; end $$;

-- she asks for BOTH, separately
select request_edit_access('11111111-1111-1111-1111-111111111111', 'price') > 0 as asked_price;
select request_edit_access('11111111-1111-1111-1111-111111111111', 'order') > 0 as asked_order;
select request_edit_access('11111111-1111-1111-1111-111111111111', 'price') = (select id from edit_access where kind = 'price') as same_price_request;
select 'two waiting requests' t, string_agg(kind, ',' order by kind) from edit_access where status = 'pending';

-- the owner gives the PRICE only
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select decide_edit_access((select id from edit_access where kind = 'price'), true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'price given -> money' t, edit_level('11111111-1111-1111-1111-111111111111');
do $$ begin if edit_level('11111111-1111-1111-1111-111111111111') <> 'money' then raise exception 'FAIL: not money'; end if; end $$;
update order_private set total = 1200, deposit = 300;
insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111111', 100);
select 'money changed ok' t, total, deposit from order_private;
do $$ begin
  begin update orders set client_name = 'Other'; raise exception 'FAIL: details changed with price access';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: details stay locked (%)', sqlerrm; end;
  begin update order_private set client_address = 'Beirut'; raise exception 'FAIL: address changed with price access';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: address stays locked'; end;
  begin insert into order_items (order_id, name) values ('11111111-1111-1111-1111-111111111111', 'Table'); raise exception 'FAIL: product added with price access';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: products stay locked'; end;
end $$;
select 'state' t, (edit_state('11111111-1111-1111-1111-111111111111') ->> 'price_until') is not null as price_open,
  (edit_state('11111111-1111-1111-1111-111111111111') ->> 'order_pending_at') is not null as order_waiting;

-- the owner gives the ORDER too -> everything
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select decide_edit_access((select id from edit_access where kind = 'order'), true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'both given -> all' t, edit_level('11111111-1111-1111-1111-111111111111');
update orders set client_name = 'Abed Saad';

-- price access ends -> only details
reset role; update edit_access set until = now() - interval '1 minute' where kind = 'price'; set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'price over -> details' t, edit_level('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin update order_private set total = 5; raise exception 'FAIL: money changed after price access ended';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: money locked again (%)', sqlerrm; end;
  if edit_level('11111111-1111-1111-1111-111111111111') <> 'details' then raise exception 'FAIL: level'; end if;
end $$;

-- 💵 Hadi (same branch, not the creator, no permission) records the 2nd payment: allowed, and it's in his name
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
insert into order_payments (order_id, amount, method, by_user, paid_at)
values ('11111111-1111-1111-1111-111111111111', 250, 'Cash', '00000000-0000-0000-0000-00000000000a', '2020-01-01');
select 'Hadi recorded a payment' t, amount, by_user = '00000000-0000-0000-0000-0000000000e2' as in_his_name, paid_at > now() - interval '1 minute' as dated_now
  from order_payments where amount = 250;
do $$ begin
  -- but he cannot change or remove one
  begin update order_payments set amount = 1 where amount = 250; raise exception 'FAIL: Hadi changed a payment';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: changing a payment still locked (%)', sqlerrm; end;
  begin delete from order_payments where amount = 250; raise exception 'FAIL: Hadi removed a payment';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: removing a payment still locked'; end;
  if not exists (select 1 from order_payments where amount = 250) then raise exception 'FAIL: payment gone'; end if;
end $$;
-- Zeina (another branch) cannot
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
do $$ begin
  begin insert into order_payments (order_id, amount) values ('11111111-1111-1111-1111-111111111111', 10); raise exception 'FAIL: other branch paid';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: other branch blocked (%)', sqlerrm; end;
end $$;

-- 🕒 the owner too: name + time always real
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into order_payments (order_id, amount, by_user, paid_at) values ('11111111-1111-1111-1111-111111111111', 77, '00000000-0000-0000-0000-0000000000e2', '2020-01-01');
select 'owner payment' t, by_user = '00000000-0000-0000-0000-00000000000a' as in_owner_name, paid_at > now() - interval '1 minute' as now_time from order_payments where amount = 77;
update order_payments set amount = 78, by_user = '00000000-0000-0000-0000-0000000000e2', paid_at = '2020-01-01' where amount = 77;
do $$ begin
  if not exists (select 1 from order_payments where amount = 78 and by_user = '00000000-0000-0000-0000-00000000000a' and paid_at > now() - interval '1 minute') then
    raise exception 'FAIL: name/time changed on correction'; end if;
  if exists (select 1 from order_payments where amount = 77) then raise exception 'FAIL: owner payment kept a fake name/time'; end if;
end $$;

-- 📞 0031: second phone — locked like the details, searchable
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update order_private set client_phone = '03 111 222', client_phone2 = '+961 71 999 888';
select 'search by phone 2' t, count(*) from search_orders('71999888');
do $$ begin if (select count(*) from search_orders('71999888')) <> 1 then raise exception 'FAIL: phone 2 not searchable'; end if; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
do $$ begin
  begin update order_private set client_phone2 = '70 000 000'; raise exception 'FAIL: phone 2 changed without permission';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: phone 2 locked (%)', sqlerrm; end;
end $$;
