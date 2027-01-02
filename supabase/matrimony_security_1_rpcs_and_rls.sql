-- ─────────────────────────────────────────────────────────────────────────────
-- Matrimony security, step 1 of 2 — run in the Supabase SQL Editor
-- Project: dcslkrgocuxcogvmvfkr (iraqibiradari.com)
--
-- 1. Closes an exposure: approved profiles (incl. phone numbers) were readable
--    by ANYONE, even without signing in. Now only signed-in, non-blocked
--    members who completed sign-up can read approved profiles (plus owners
--    their own, plus admins everything).
-- 2. Adds server-side functions that record the audit log themselves:
--      matrimony_open_profile   -> profile for the detail page + logs the view
--      matrimony_reveal_contact -> gives the phone number + logs the click
--    (rate-limited, and refuse blocked members)
-- 3. Members can no longer write 'profile_view' / 'whatsapp_click' rows
--    themselves (so those rows can only come from the functions above).
--
-- Safe to run before the new site code is live: it only adds things and
-- tightens who can read.  Step 2 (locking phone columns) comes afterwards.
-- ─────────────────────────────────────────────────────────────────────────────

-- helper: signed in + has a matrimony member record + not blocked
create or replace function public.matrimony_is_active_member()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.matrimony_members m
    where m.user_id = auth.uid()
      and coalesce(m.is_blocked, false) = false
  );
$$;
revoke all on function public.matrimony_is_active_member() from public;
grant execute on function public.matrimony_is_active_member() to authenticated;

-- 1. Who can read profile rows
drop policy if exists "Members can read own profiles" on public.matrimony_profiles;
drop policy if exists "Read own or approved profiles"  on public.matrimony_profiles;
create policy "Read own or approved profiles"
  on public.matrimony_profiles for select
  to authenticated
  using (
    auth.uid() = user_id
    or (status = 'approved' and public.matrimony_is_active_member())
  );
-- (the existing "Admin can manage profiles" policy keeps admin access)

-- 3. Audit rows for profile views / contact clicks come only from the functions
drop policy if exists "Users can log own activity" on public.matrimony_activity_log;
create policy "Users can log own activity"
  on public.matrimony_activity_log for insert
  with check (
    auth.uid() = user_id
    and event_type not in ('profile_view', 'whatsapp_click', 'contact_reveal')
  );

-- internal: write an audit row with identity taken from the database, not the browser
create or replace function public.matrimony_audit(p_event text, p_meta jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_name text;
  v_mobile text;
begin
  select m.full_name, m.mobile into v_name, v_mobile
    from public.matrimony_members m where m.user_id = auth.uid();
  insert into public.matrimony_activity_log (user_id, user_email, event_type, meta)
  values (
    auth.uid(),
    auth.jwt() ->> 'email',
    p_event,
    coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('viewer_name', v_name, 'viewer_mobile', v_mobile)
  );
end;
$$;
revoke all on function public.matrimony_audit(text, jsonb) from public;

-- 2a. Open one profile (detail page). Phone comes back masked.
create or replace function public.matrimony_open_profile(p_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  p public.matrimony_profiles%rowtype;
  masked text;
begin
  if auth.uid() is null or not public.matrimony_is_active_member() then
    return null;
  end if;

  select * into p from public.matrimony_profiles
   where id = p_id and (status = 'approved' or user_id = auth.uid());
  if not found then
    return null;
  end if;

  perform public.matrimony_audit('profile_view', jsonb_build_object(
    'profile_id', p.id,
    'candidate_name', p.candidate_name,
    'candidate_phone', p.phone_whatsapp,
    'contact_person', p.contact_person_name
  ));

  masked := case
    when p.phone_whatsapp is null or p.phone_whatsapp = '' then null
    when length(p.phone_whatsapp) <= 5 then p.phone_whatsapp
    else left(p.phone_whatsapp, 3) || repeat('•', greatest(length(p.phone_whatsapp) - 6, 2)) || right(p.phone_whatsapp, 3)
  end;

  return (to_jsonb(p) - 'phone_whatsapp' - 'email' - 'photo_url' - 'admin_notes' - 'browser_hint')
         || jsonb_build_object('phone_masked', masked, 'has_phone', (p.phone_whatsapp is not null and p.phone_whatsapp <> ''));
end;
$$;
revoke all on function public.matrimony_open_profile(uuid) from public;
grant execute on function public.matrimony_open_profile(uuid) to authenticated;

-- 2b. Reveal the phone number (WhatsApp click). Logged, rate-limited.
create or replace function public.matrimony_reveal_contact(p_id uuid)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  p public.matrimony_profiles%rowtype;
  recent int;
begin
  if auth.uid() is null or not public.matrimony_is_active_member() then
    raise exception 'not_allowed';
  end if;

  select count(*) into recent from public.matrimony_activity_log
   where user_id = auth.uid() and event_type = 'whatsapp_click'
     and created_at > now() - interval '1 hour';
  if recent >= 40 then
    raise exception 'rate_limited';
  end if;

  select * into p from public.matrimony_profiles
   where id = p_id and (status = 'approved' or user_id = auth.uid());
  if not found or coalesce(p.phone_whatsapp, '') = '' then
    raise exception 'not_found';
  end if;

  perform public.matrimony_audit('whatsapp_click', jsonb_build_object(
    'profile_id', p.id,
    'candidate_name', p.candidate_name,
    'candidate_phone', p.phone_whatsapp,
    'contact_person', p.contact_person_name
  ));
  return p.phone_whatsapp;
end;
$$;
revoke all on function public.matrimony_reveal_contact(uuid) from public;
grant execute on function public.matrimony_reveal_contact(uuid) to authenticated;

-- 2c. Admin: all profiles with every column (used once step 2 locks the columns)
create or replace function public.matrimony_admin_profiles()
returns setof public.matrimony_profiles
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not_allowed';
  end if;
  return query select * from public.matrimony_profiles;
end;
$$;
revoke all on function public.matrimony_admin_profiles() from public;
grant execute on function public.matrimony_admin_profiles() to authenticated;

-- 2d. A member's own admin notes (e.g. the reason a profile was returned)
create or replace function public.matrimony_my_profile_notes()
returns table (id uuid, admin_notes text)
language sql stable security definer
set search_path = public
as $$
  select p.id, p.admin_notes from public.matrimony_profiles p where p.user_id = auth.uid();
$$;
revoke all on function public.matrimony_my_profile_notes() from public;
grant execute on function public.matrimony_my_profile_notes() to authenticated;
