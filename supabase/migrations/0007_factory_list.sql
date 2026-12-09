-- =====================================================================
-- 0007: Arabic factory names + the full factory list (15 factories)
-- Run once after 0006 (Dashboard -> SQL Editor). Safe to re-run: never duplicates,
-- and fixes names from an earlier version of this file if that one was run.
-- Later spelling fixes: in the app, Factories -> the factory -> Edit.
-- =====================================================================
alter table public.factories add column if not exists name_ar text;

-- 1) the two that already existed (+ names from the earlier version of this file)
update public.factories set name = 'Mhmd Assaf'
 where name in ('Assaf Factory', 'Mohamad Assaf') and not exists (select 1 from public.factories where name = 'Mhmd Assaf');
update public.factories set name = 'Ahmad Al Kassem'
 where name in ('Kassem Factory', 'Kassem') and not exists (select 1 from public.factories where name = 'Ahmad Al Kassem');
update public.factories set name = 'Abu Ammar'
 where name = 'Abou Ammar' and not exists (select 1 from public.factories where name = 'Abu Ammar');
update public.factories set name = 'Zaatar Ein Remmeneh'
 where name = 'Zaatar Ein El Remmaneh' and not exists (select 1 from public.factories where name = 'Zaatar Ein Remmeneh');

-- 2) wrong guesses from the earlier version: removed if nothing was ever sent to them
delete from public.factories f
 where f.name in ('Ali Hamadi', 'Wissam Chokor', 'Ahmad Al Fahham', 'Haidar Warde', 'Ribal Aoun', 'Zaki')
   and not exists (select 1 from public.factory_sends s where s.factory_id = f.id);

-- 3) the list (adds what's missing, sets the Arabic name and order of everything)
insert into public.factories (name, name_ar, sort) values
  ('Ali Jaber',           'علي جابر',          1),
  ('Wisam Batakje',       'وسام بطكجي',        2),
  ('Ahmad Al Kassem',     'أحمد القاسم',       3),
  ('Khaled Jojo',         'خالد جوجو',         4),
  ('Mhmd Assaf',          'محمد عساف',         5),
  ('Haidoura',            'حيدورة',            6),
  ('Rital Aramoun',       'ريتال عرمون',       7),
  ('Warehouse',           'مستودع',            8),
  ('Zaher Haddad',        'زاهر حداد',         9),
  ('Abu Ammar',           'أبو عمار',         10),
  ('Bassel Bordo',        'باسل بوردو',       11),
  ('Zaatar',              'زعتر',             12),
  ('Samir Mrad',          'سمير مراد',        13),
  ('Zaatar Ein Remmeneh', 'زعتر عين الرمانة', 14),
  ('Gallery Damour',      'غاليري الدامور',   15)
on conflict (name) do update set name_ar = excluded.name_ar, sort = excluded.sort, active = true;
