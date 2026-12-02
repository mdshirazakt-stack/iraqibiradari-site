-- ─────────────────────────────────────────────────────────────────────────────
-- Obituaries: let an active admin correct a notice posted by someone else.
-- Run once in Supabase SQL Editor, AFTER obituaries_search_update.sql and
-- admin_system_migration.sql. Safe to re-run. (Adds one function; no data changes.)
--
-- Same validation as the poster's own edit. The poster's name, relationship and
-- mobile number are left exactly as they were. Each edit goes to the admin log.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.admin_update_obituary(p_id text, p_data jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  o       public.obituaries;
  c       jsonb;
  v_email text := auth.jwt() ->> 'email';
begin
  if not coalesce(public.is_platform_admin(), false) then
    raise exception 'Please sign in to the admin page first.';
  end if;
  select * into o from public.obituaries where id = p_id;
  if not found then
    raise exception 'This obituary no longer exists.';
  end if;

  c := public._obit_clean(p_data || jsonb_build_object(
         'poster_name', o.poster_name, 'poster_relation', o.poster_relation,
         'poster_mobile', o.poster_mobile));

  update public.obituaries set
    honorific = c ->> 'honorific', name = c ->> 'name', gender = c ->> 'gender',
    relations = c -> 'relations', city = c ->> 'city', residence_area = c ->> 'residence_area',
    native_place = c ->> 'native_place', age = (c ->> 'age')::integer, passed_on = (c ->> 'passed_on')::date,
    janaza_date = (c ->> 'janaza_date')::date, janaza_place = c ->> 'janaza_place',
    janaza_timing = c ->> 'janaza_timing', leaves_from_kind = c ->> 'leaves_from_kind',
    leaves_from_other = c ->> 'leaves_from_other', leaves_from_time = c ->> 'leaves_from_time',
    burial_text = c ->> 'burial_text', message = c ->> 'message', condolence_names = c -> 'condolence_names',
    updated_at = now()
  where id = p_id;

  insert into public.admin_activity_log (admin_email, admin_name, admin_role, action, section, target_id, target_title)
  select v_email, coalesce(a.name, v_email), coalesce(a.role, 'superadmin'), 'update', 'obituaries',
         p_id, (c ->> 'name') || ' (' || (c ->> 'passed_on') || ')'
    from (select 1) x
    left join public.admin_users a on a.email = v_email;

  return json_build_object('id', p_id);
end;
$$;

revoke all on function public.admin_update_obituary(text, jsonb) from public, anon;
grant execute on function public.admin_update_obituary(text, jsonb) to authenticated;
