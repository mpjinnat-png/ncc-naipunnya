-- Naipunnya NCC V5: database-backed first-login gate.
-- REVIEW DRAFT. Back up the schema and inspect current policies before running.
-- This migration changes functions/policies only; it does not alter cadet register rows.

CREATE OR REPLACE FUNCTION public.cadet_first_login_pending()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT p.must_change_password
     FROM public.profiles AS p
     WHERE p.id = auth.uid()
       AND p.role = 'cadet'
     LIMIT 1),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.cadet_first_login_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cadet_first_login_pending() TO authenticated;

-- Replace the known policies from the verified policy inventory.
DROP POLICY IF EXISTS "profiles_read_self_or_ano" ON public.profiles;
CREATE POLICY "profiles_read_self_or_ano" ON public.profiles
FOR SELECT TO authenticated
USING (public.is_ano() OR (id = auth.uid() AND NOT public.cadet_first_login_pending()));

DROP POLICY IF EXISTS "cadets_read_self_or_ano" ON public.cadets;
CREATE POLICY "cadets_read_self_or_ano" ON public.cadets
FOR SELECT TO authenticated
USING (public.is_ano() OR (id = public.current_cadet_id() AND NOT public.cadet_first_login_pending()));

DROP POLICY IF EXISTS "attendance_read_self_or_ano" ON public.attendance;
CREATE POLICY "attendance_read_self_or_ano" ON public.attendance
FOR SELECT TO authenticated
USING (public.is_ano() OR (cadet_id = public.current_cadet_id() AND NOT public.cadet_first_login_pending()));

DROP POLICY IF EXISTS "camps_read_authenticated" ON public.camps;
CREATE POLICY "camps_read_authenticated" ON public.camps
FOR SELECT TO authenticated
USING (public.is_ano() OR NOT public.cadet_first_login_pending());

DROP POLICY IF EXISTS "camp_participants_read_self_or_ano" ON public.camp_participants;
CREATE POLICY "camp_participants_read_self_or_ano" ON public.camp_participants
FOR SELECT TO authenticated
USING (public.is_ano() OR (cadet_id = public.current_cadet_id() AND NOT public.cadet_first_login_pending()));

DROP POLICY IF EXISTS "profile_requests_read_self_or_ano" ON public.profile_change_requests;
CREATE POLICY "profile_requests_read_self_or_ano" ON public.profile_change_requests
FOR SELECT TO authenticated
USING (public.is_ano() OR (submitted_by = auth.uid() AND cadet_id = public.current_cadet_id() AND NOT public.cadet_first_login_pending()));

DROP POLICY IF EXISTS "profile_requests_cadet_submit" ON public.profile_change_requests;
CREATE POLICY "profile_requests_cadet_submit" ON public.profile_change_requests
FOR INSERT TO authenticated
WITH CHECK (submitted_by = auth.uid() AND cadet_id = public.current_cadet_id() AND NOT public.cadet_first_login_pending());

DROP POLICY IF EXISTS "camp_submissions_read_self_or_ano" ON public.camp_submissions;
CREATE POLICY "camp_submissions_read_self_or_ano" ON public.camp_submissions
FOR SELECT TO authenticated
USING (public.is_ano() OR (submitted_by = auth.uid() AND cadet_id = public.current_cadet_id() AND NOT public.cadet_first_login_pending()));

DROP POLICY IF EXISTS "camp_submissions_cadet_submit" ON public.camp_submissions;
CREATE POLICY "camp_submissions_cadet_submit" ON public.camp_submissions
FOR INSERT TO authenticated
WITH CHECK (submitted_by = auth.uid() AND cadet_id = public.current_cadet_id() AND NOT public.cadet_first_login_pending());

DROP POLICY IF EXISTS "certificates_read_self_or_ano" ON public.certificates;
CREATE POLICY "certificates_read_self_or_ano" ON public.certificates
FOR SELECT TO authenticated
USING (public.is_ano() OR (cadet_id = public.current_cadet_id() AND NOT public.cadet_first_login_pending()));

DROP POLICY IF EXISTS "notices_read_by_audience" ON public.notices;
CREATE POLICY "notices_read_by_audience" ON public.notices
FOR SELECT TO authenticated
USING (
  public.is_ano()
  OR (
    NOT public.cadet_first_login_pending()
    AND published
    AND (audience = 'all' OR audience = 'cadets')
  )
);

-- Remove client-created audit entries; Edge Functions use the server secret.
DROP POLICY IF EXISTS "audit_log_auth_insert" ON public.audit_log;
REVOKE INSERT ON public.audit_log FROM anon, authenticated;

-- Note: Storage buckets/policies, other schemas, future RPCs, and any new policies
-- require separate review. Existing ANO management policies are intentionally retained.
