-- =====================================================================
-- 0007: Arabic factory names + the full factory list
-- Run once after 0006 (Dashboard -> SQL Editor). Safe to re-run (never duplicates).
-- Wrong spelling? Fix it later in the app: Factories -> the factory -> Edit.
-- =====================================================================
alter table public.factories add column if not exists name_ar text;

-- the two that already exist: Assaf = Mohamad Assaf
update public.factories set name = 'Mohamad Assaf', name_ar = 'محمد عساف'
 where name in ('Assaf Factory', 'Mohamad Assaf');
update public.factories set name = 'Kassem', name_ar = 'قاسم'
 where name in ('Kassem Factory', 'Kassem');

insert into public.factories (name, name_ar, sort) values
  ('Ali Hamadi',             'علي حمادي',        3),
  ('Wissam Chokor',          'وسام شكر',          4),
  ('Ahmad Al Fahham',        'أحمد الفحام',       5),
  ('Khaled Jojo',            'خالد جوجو',         6),
  ('Haidar Warde',           'حيدر وردة',         7),
  ('Ribal Aoun',             'رئبال عون',         8),
  ('Warehouse',              'مستودع',            9),
  ('Zaher Haddad',           'زاهر حداد',        10),
  ('Abou Ammar',             'أبو عمار',         11),
  ('Bassel Bordo',           'باسل بوردو',       12),
  ('Zaki',                   'زكي',              13),
  ('Samir Mrad',             'سمير مراد',        14),
  ('Gallery Damour',         'غاليري الدامور',   15),
  ('Zaatar Ein El Remmaneh', 'زعتر عين الرمانة', 16)
on conflict (name) do nothing;
