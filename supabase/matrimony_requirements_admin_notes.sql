-- Lets the admin save private notes on a Seeker (match requirement), as on Profiles.
alter table public.matrimony_requirements add column if not exists admin_notes text;
