\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000f1','sup@x'),('00000000-0000-0000-0000-0000000000f2','sup2@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000f1','Rami Supervisor','rami','supervisor',true,null),
  ('00000000-0000-0000-0000-0000000000f2','Old Supervisor','old','supervisor',false,null);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select 'supervisor = owner powers (t)' t, is_owner(), is_manager();
insert into orders (id, branch_id, client_name, title) values ('11111111-1111-1111-1111-111111111111','zaatar-beirut','Karim','x');
insert into order_private (order_id, deposit, item_prices) values ('11111111-1111-1111-1111-111111111111', 100, '{}');
insert into factories (name) values ('Test Factory');
insert into drivers (name) values ('Test Driver');
update drivers set phone = '1' where name = 'Test Driver';
select 'sees prices (1)' t, count(*) from order_private;
delete from orders where id = '11111111-1111-1111-1111-111111111111';
select 'deleted order (0 left)' t, count(*) from orders;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
select 'disabled supervisor has nothing (f)' t, is_owner();
