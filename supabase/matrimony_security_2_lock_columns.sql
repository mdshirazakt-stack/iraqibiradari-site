-- ─────────────────────────────────────────────────────────────────────────────
-- Matrimony security, step 2 of 2 — run ONLY AFTER:
--   * step 1 has been run, and
--   * the matching site code is live and you have tested as a member that
--     opening a profile and "Contact on WhatsApp" still work.
--
-- Hides the sensitive columns (phone, email, legacy photo link, admin notes,
-- browser hint) from the browser entirely. They can then only be reached
-- through the logged functions from step 1 (members) or the admin function.
--
-- ROLLBACK if anything misbehaves:
--   grant select on public.matrimony_profiles to authenticated;
-- ─────────────────────────────────────────────────────────────────────────────

revoke select on public.matrimony_profiles from anon, authenticated;

grant select (
  id, candidate_name, candidate_gender, age, dob, marital_status, education, profession,
  city, country, family_background, expectations, contact_person_name, relationship_to_candidate,
  consent_confirmed, status, created_at, updated_at, user_id, initials,
  native_location, birth_location, current_location, akt_profile_url, akt_verified,
  published, closed_on, admin_feedback, meta, photo_path
) on public.matrimony_profiles to authenticated;
