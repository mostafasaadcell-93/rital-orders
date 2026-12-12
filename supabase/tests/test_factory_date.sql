\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000e1','e@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour');
set role authenticated;

-- Rana creates an order with both dates
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into orders (id, branch_id, client_name, title, delivery_date, factory_date)
values ('11111111-1111-1111-1111-111111111111','rital-damour','Abed','Sofa','2030-02-20','2030-02-10');
select 'both dates saved' t, delivery_date, factory_date from orders;

-- within 30 min she can change the factory date, and it shows in the history
update orders set factory_date = '2030-02-12';
select 'factory date edited + logged' t, factory_date, (select count(*) from order_events where kind = 'edited') from orders;
do $$ begin
  if (select count(*) from order_events where kind = 'edited') <> 1 then raise exception 'FAIL: edit not logged'; end if;
end $$;

-- 40 minutes later: locked
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a'; reset role; update orders set created_at = now() - interval '40 minutes'; set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  begin update orders set factory_date = '2030-03-01'; raise exception 'FAIL: factory date changed after 30 min';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: factory date locked (%)', sqlerrm; end;
end $$;

-- the owner can always change it
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update orders set factory_date = null;
select 'owner cleared it' t, factory_date is null from orders;
