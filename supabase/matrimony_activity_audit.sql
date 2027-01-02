-- ─────────────────────────────────────────────────────────────────────────────
-- Matrimony activity log: make it a private audit trail — run once in the
-- Supabase SQL Editor (project dcslkrgocuxcogvmvfkr).
--
-- The log now records phone numbers (the viewer's mobile and the candidate's
-- contact number that was shown), so it must NOT be readable by ordinary
-- signed-in members. Only the site admin can read it. Members can still add
-- their own rows; nobody can edit or delete rows from the browser.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy if exists "Authenticated users can read activity" on public.matrimony_activity_log;
drop policy if exists "Admin can read activity" on public.matrimony_activity_log;

create policy "Admin can read activity"
  on public.matrimony_activity_log for select
  using ((auth.jwt() ->> 'email') = 'mdshiraz.ib@outlook.com');

-- Search helpers for investigations
create index if not exists matrimony_activity_log_meta_idx
  on public.matrimony_activity_log using gin (meta);
