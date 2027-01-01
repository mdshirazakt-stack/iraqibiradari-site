-- ─────────────────────────────────────────────────────────────────────────────
-- Matrimony public preview — run once in the Supabase SQL Editor
-- Project: dcslkrgocuxcogvmvfkr  (iraqibiradari.com)
--
-- Powers the "profiles waiting for you" teaser on the matrimony landing page
-- for visitors who are NOT signed in. It returns ONLY non-identifying fields
-- (no name, no contact details, no DOB — just age) for approved profiles, so
-- it keeps working even after the table's read policy is tightened later.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.matrimony_public_preview(tile_limit int default 6)
returns json
language sql
stable
security definer
set search_path = public
as $$
  with a as (
    select *
    from public.matrimony_profiles
    where status = 'approved'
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
          akt_verified
        from a
        order by created_at desc
        limit least(greatest(tile_limit, 1), 12)
      ) t
    ), '[]'::json)
  );
$$;

revoke all on function public.matrimony_public_preview(int) from public;
grant execute on function public.matrimony_public_preview(int) to anon, authenticated;
