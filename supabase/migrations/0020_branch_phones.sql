-- =====================================================================
-- 0020: correct branch phone numbers (shown in the app, PDFs and the factory instructions)
--   Rital Aramoun  71 392 086
--   Rital Damour   78 842 750
--   (Zaatar Beirut unchanged: 71 860 894)
-- Run once (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================
update public.branches set phone = '+961 71 392 086' where id = 'rital-aramoun';
update public.branches set phone = '+961 78 842 750' where id = 'rital-damour';
select id, name, phone from public.branches order by sort;
