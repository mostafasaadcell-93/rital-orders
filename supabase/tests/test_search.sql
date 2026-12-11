\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-0000000000b1','w@x'),('00000000-0000-0000-0000-0000000000e1','e@x');
insert into profiles (id, full_name, username, role, active, branch_id) values
  ('00000000-0000-0000-0000-00000000000a','Owner',null,'owner',true,null),
  ('00000000-0000-0000-0000-0000000000b1','Ali','ali','worker',true,null),
  ('00000000-0000-0000-0000-0000000000e1','Rana','rana','employee',true,'rital-damour');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into orders (id, branch_id, client_name, title, notes) values
  ('11111111-1111-1111-1111-111111111111','rital-damour','Mona Haddad','Perla Salon','after 4 PM'),
  ('11111111-1111-1111-1111-111111111112','zaatar-beirut','Karim Aoun','Bed',null);
insert into order_items (order_id, name, color, factory_id) values
  ('11111111-1111-1111-1111-111111111111','Perla Salon','Grey velvet',(select id from factories order by sort limit 1)),
  ('11111111-1111-1111-1111-111111111112','Bed','Beige',null);
insert into order_private (order_id, client_phone) values ('11111111-1111-1111-1111-111111111111','+961 03 123 456'),('11111111-1111-1111-1111-111111111112','71 999 888');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'worker: velvet'   t, count(*) from search_orders('VELVET');
select 'worker: phone 03123456 -> Mona' t, (select client_name from orders where id in (select search_orders('03 123 456')));
select 'worker: phone 3123456 (no 0)' t, count(*) from search_orders('3123456');
select 'worker: +961 3 123456' t, count(*) from search_orders('+961 3 123456');
select 'worker: 0096171999888' t, count(*) from search_orders('00961 71 999 888');
select 'worker: 5 digits = no phone search' t, count(*) from search_orders('99988');
select 'worker: branch Zaatar' t, count(*) from search_orders('zaatar');
select 'worker: brand Maison' t, count(*) from search_orders('maison');
select 'worker: factory' t, count(*) from search_orders((select lower(name) from factories order by sort limit 1));
select 'worker: order no' t, count(*) from search_orders('RD-00');
select 'worker still cannot read phones' t, count(*) from order_private;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'employee Damour: Karim (Zaatar) hidden' t, count(*) from search_orders('karim');
-- Arabic names / English typing (and the other way), Arabic digits
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into orders (id, branch_id, client_name, title) values
  ('11111111-1111-1111-1111-111111111113','rital-damour','منى حدّاد','كنبة'),
  ('11111111-1111-1111-1111-111111111114','rital-damour','Georges Chahine','Sofa');
insert into order_private (order_id, client_phone) values ('11111111-1111-1111-1111-111111111113','03 555 777');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'sound: ' || q t, (select string_agg(client_name, ', ') from orders where id in (select search_orders(q))) found
  from unnest(array['mona','haddad','mona haddad','منى','حداد','جورج','شاهين','georges chahine','كنبة','٠٣ ٥٥٥ ٧٧٧','mona karim']) q;
select 'name_skel' t, name_skel('Mohammed'), name_skel('محمد'), name_skel('Haddad'), name_skel('حدّاد');
