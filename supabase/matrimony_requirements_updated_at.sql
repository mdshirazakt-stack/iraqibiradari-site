-- The seekers table never had an updated_at column, so every admin status
-- change / notes save (and the member's "My submissions" refresh) failed.
alter table public.matrimony_requirements
  add column if not exists updated_at timestamptz not null default now();
