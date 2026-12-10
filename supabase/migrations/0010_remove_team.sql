-- =====================================================================
-- 0010: remove a worker / employee for good, but keep their name on old orders
--   The login is destroyed (locked forever, username freed for someone new);
--   the name card stays (hidden from the Team page) so every order still shows who did what.
-- Run once after 0009 (Dashboard -> SQL Editor). Safe to re-run.
-- Then update the manage-workers Edge Function (it does the removal).
-- =====================================================================
alter table public.profiles add column if not exists removed_at timestamptz;
