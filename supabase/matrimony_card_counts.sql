-- Counts shown on the browse cards for signed-in members.
-- Counts only (never who). The owner's own activity is excluded.
create or replace function public.matrimony_profile_counts()
returns table (profile_id uuid, views bigint, shortlists bigint, whatsapp bigint)
language sql stable security definer
set search_path = public
as $$
  select p.id,
    (select count(*) from public.matrimony_activity_log l
      where l.event_type = 'profile_view' and l.meta ->> 'profile_id' = p.id::text
        and l.user_id is distinct from p.user_id and not public.matrimony_is_admin_email(l.user_email)),
    (select count(*) from public.matrimony_shortlists s
      where s.profile_id = p.id and s.user_id is distinct from p.user_id),
    (select count(*) from public.matrimony_activity_log l
      where l.event_type = 'whatsapp_click' and l.meta ->> 'profile_id' = p.id::text
        and l.user_id is distinct from p.user_id and not public.matrimony_is_admin_email(l.user_email))
  from public.matrimony_profiles p
  where p.status = 'approved' and public.matrimony_is_active_member();
$$;
revoke all on function public.matrimony_profile_counts() from public;
grant execute on function public.matrimony_profile_counts() to authenticated;
