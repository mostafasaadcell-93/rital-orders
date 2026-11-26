-- Each branch has its own brand on the client PDF.
-- Safe to run more than once. Run after 0001 (Dashboard -> SQL Editor).
update public.branches set brand = 'Rital Furniture'                    where id = 'rital-aramoun';
update public.branches set brand = 'Maison du Rital'                    where id = 'rital-damour';
update public.branches set brand = 'Gallery Zaatar', phone = '+961 71 860 894' where id = 'zaatar-beirut';
