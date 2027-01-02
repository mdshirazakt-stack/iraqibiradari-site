-- ─────────────────────────────────────────────────────────────────────────────
-- Matrimony: view / shortlist counts on the teaser + "who visited my profile"
-- Project: dcslkrgocuxcogvmvfkr  (iraqibiradari.com)
-- Run AFTER matrimony_security_1_rpcs_and_rls.sql (that is what records views).
--
-- 1. matrimony_public_preview now also returns, per tile, how many times the
--    profile was viewed and how many members shortlisted it (counts only,
--    never who).  The profile owner's own views/shortlists are not counted.
-- 2. matrimony_profile_visitors(p_id): ONLY the member who posted the profile
--    gets the list of visitors (name, mobile, email, native + current place,
--    visit count, visit times).  Anyone else gets an error.
-- ─────────────────────────────────────────────────────────────────────────────

-- true when the email belongs to an admin (their visits are never counted)
create or replace function public.matrimony_is_admin_email(e text)
returns boolean language sql stable security definer set search_path = public as $$
  select lower(coalesce(e,'')) = 'mdshiraz.ib@outlook.com'
      or exists (select 1 from public.admin_users a
                  where lower(a.email) = lower(coalesce(e,'')) and a.is_active = true);
$$;
revoke all on function public.matrimony_is_admin_email(text) from public;

create or replace function public.matrimony_public_preview(tile_limit int default 6)
returns json
language sql
stable
security definer
set search_path = public
as $$
  with a as (
    select * from public.matrimony_profiles where status = 'approved'
  )
  select json_build_object(
    'total',    (select count(*) from a),
    'verified', (select count(*) from a where akt_verified),
    'cities',   (select count(distinct lower(trim(current_location)))
                 from a where coalesce(trim(current_location), '') <> ''),
    'tiles',    coalesce((
      select json_agg(t) from (
        select
          candidate_gender  as gender,
          case when dob::text ~ '^\d{4}-\d{2}-\d{2}'
               then extract(year from age(dob::text::date))::int
               else age
          end               as age,
          marital_status,
          native_location,
          current_location,
          profession,
          akt_verified,
          (select count(*) from public.matrimony_activity_log l
            where l.event_type = 'profile_view'
              and l.meta ->> 'profile_id' = a.id::text
              and l.user_id is distinct from a.user_id and not public.matrimony_is_admin_email(l.user_email))          as views,
          (select count(*) from public.matrimony_shortlists s
            where s.profile_id = a.id
              and s.user_id is distinct from a.user_id)          as shortlists
        from a
        order by created_at desc
        limit least(greatest(tile_limit, 1), 12)
      ) t
    ), '[]'::json)
  );
$$;
revoke all on function public.matrimony_public_preview(int) from public;
grant execute on function public.matrimony_public_preview(int) to anon, authenticated;

-- Owner-only visitor list
create or replace function public.matrimony_profile_visitors(p_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  owner uuid;
  result jsonb;
begin
  select user_id into owner from public.matrimony_profiles where id = p_id;
  if owner is null or owner is distinct from auth.uid() then
    raise exception 'not_allowed';
  end if;

  select jsonb_build_object(
    'views',      coalesce((select count(*) from public.matrimony_activity_log l
                            where l.event_type = 'profile_view' and l.meta ->> 'profile_id' = p_id::text
                              and l.user_id is distinct from owner and not public.matrimony_is_admin_email(l.user_email)), 0),
    'shortlists', coalesce((select count(*) from public.matrimony_shortlists s
                            where s.profile_id = p_id and s.user_id is distinct from owner), 0),
    'visitors',   coalesce((
      select jsonb_agg(v order by v.last_visit desc) from (
        select
          l.user_id,
          coalesce(m.full_name, max(l.meta ->> 'viewer_name'))     as name,
          coalesce(m.mobile,    max(l.meta ->> 'viewer_mobile'))   as mobile,
          max(l.user_email)                                        as email,
          m.native_location                                        as native_place,
          m.current_location                                       as current_place,
          count(*)                                                 as visits,
          min(l.created_at)                                        as first_visit,
          max(l.created_at)                                        as last_visit,
          (select jsonb_agg(t order by t desc) from (
              select l2.created_at as t from public.matrimony_activity_log l2
              where l2.event_type = 'profile_view' and l2.meta ->> 'profile_id' = p_id::text
                and l2.user_id = l.user_id and not public.matrimony_is_admin_email(l2.user_email)
              order by l2.created_at desc limit 20) x)             as times
        from public.matrimony_activity_log l
        left join public.matrimony_members m on m.user_id = l.user_id
        where l.event_type = 'profile_view'
          and l.meta ->> 'profile_id' = p_id::text
          and l.user_id is distinct from owner and not public.matrimony_is_admin_email(l.user_email)
        group by l.user_id, m.full_name, m.mobile, m.native_location, m.current_location
      ) v
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.matrimony_profile_visitors(uuid) from public;
grant execute on function public.matrimony_profile_visitors(uuid) to authenticated;
