-- ─────────────────────────────────────────────────────────────────────────────
-- Matrimony: AKT-link gate, member blocking, admin review
-- Run once in the Supabase SQL Editor (project: dcslkrgocuxcogvmvfkr)
--
-- * Members get 72 hours from first sign-in to share an AKT profile link.
--   After that, access is paused until a link is submitted (pending review
--   counts as submitted). Admin accepts / rejects links; a rejection starts a
--   fresh 72 hours.
-- * Admin can block / unblock members at any time.
-- * Existing members get a fresh 72 hours from the moment this script runs.
-- * A trigger stops members from editing their own review/block/deadline
--   fields from the browser; only the site admin (or service role) can.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.matrimony_members
  add column if not exists akt_link_status  text not null default 'none',
  add column if not exists akt_deadline_at  timestamptz,
  add column if not exists akt_reviewed_at  timestamptz,
  add column if not exists akt_review_note  text,
  add column if not exists akt_email_sent_at timestamptz,
  add column if not exists akt_email_error  text,
  add column if not exists is_blocked       boolean not null default false,
  add column if not exists blocked_reason   text,
  add column if not exists blocked_at       timestamptz;

alter table public.matrimony_members
  drop constraint if exists matrimony_members_akt_link_status_chk;
alter table public.matrimony_members
  add constraint matrimony_members_akt_link_status_chk
  check (akt_link_status in ('none','pending','accepted','rejected'));

-- New members: 72 hours from row creation
alter table public.matrimony_members
  alter column akt_deadline_at set default (now() + interval '72 hours');

-- Existing members: fresh 72 hours from go-live; a link already on file goes to review
update public.matrimony_members
   set akt_deadline_at = now() + interval '72 hours'
 where akt_deadline_at is null;

update public.matrimony_members
   set akt_link_status = 'pending'
 where akt_link_status = 'none'
   and coalesce(trim(akt_profile_url), '') <> '';

-- ── Guard trigger ────────────────────────────────────────────────────────────
create or replace function public.matrimony_members_guard()
returns trigger
language plpgsql
as $$
begin
  -- Site admin and service role may change anything
  if (auth.jwt() ->> 'email') = 'mdshiraz.ib@outlook.com'
     or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.is_blocked      := false;
    new.blocked_reason  := null;
    new.blocked_at      := null;
    new.akt_deadline_at := now() + interval '72 hours';
    new.akt_reviewed_at := null;
    new.akt_review_note := null;
    new.akt_email_sent_at := null;
    new.akt_email_error := null;
    new.akt_link_status := case when coalesce(trim(new.akt_profile_url), '') <> ''
                                then 'pending' else 'none' end;
    return new;
  end if;

  -- UPDATE by a member: protected fields keep their old values
  new.is_blocked      := old.is_blocked;
  new.blocked_reason  := old.blocked_reason;
  new.blocked_at      := old.blocked_at;
  new.akt_deadline_at := old.akt_deadline_at;
  new.akt_reviewed_at := old.akt_reviewed_at;
  new.akt_review_note := old.akt_review_note;
  new.akt_email_sent_at := old.akt_email_sent_at;
  new.akt_email_error := old.akt_email_error;
  new.akt_link_status := old.akt_link_status;

  -- Changing the link sends it back for review
  if new.akt_profile_url is distinct from old.akt_profile_url then
    new.akt_link_status := case when coalesce(trim(new.akt_profile_url), '') <> ''
                                then 'pending' else 'none' end;
  end if;
  return new;
end;
$$;

drop trigger if exists matrimony_members_guard_trg on public.matrimony_members;
create trigger matrimony_members_guard_trg
  before insert or update on public.matrimony_members
  for each row execute function public.matrimony_members_guard();

create index if not exists matrimony_members_akt_status_idx
  on public.matrimony_members (akt_link_status, is_blocked);
