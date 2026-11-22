-- Run ONCE after creating the owner's login in:
-- Supabase Dashboard -> Authentication -> Users -> Add user -> Create new user
-- (email + password, tick "Auto Confirm User").
-- Then replace the email and name below and run this in the SQL Editor.

insert into public.profiles (id, full_name, role)
select id, 'Owner Full Name', 'owner'
from auth.users
where email = 'owner@example.com'
on conflict (id) do update set role = 'owner', active = true;
