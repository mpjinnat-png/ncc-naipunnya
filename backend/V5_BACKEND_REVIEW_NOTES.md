# Naipunnya NCC V5 — review draft

## Important
This package is a review draft, not a production-certified release. Do not deploy until the migration and all three functions have been reviewed against the live project and tested with `NCC-TEST-001`.

## Contents
- `supabase/functions/ano-create-cadet/index.ts`
- `supabase/functions/cadet-login/index.ts`
- `supabase/functions/cadet-change-initial-password/index.ts`
- `supabase/migrations/20261124_first_login_db_gate.sql`
- `supabase/config.toml`

## Required Edge Function environment
Supabase-managed variables expected by the code:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEYS` (JSON map with `default`) or `SUPABASE_ANON_KEY`
- `SUPABASE_SECRET_KEYS` (JSON map containing key `naipunnya-ncc-secure-server`) or `SUPABASE_SERVICE_ROLE_KEY`

Add `ALLOWED_ORIGINS` as a comma-separated list of exact browser origins. Example only:
`https://YOUR-DEPLOYMENT-DOMAIN`

Do not put secret values in source files, GitHub, screenshots, or chat.

## Important deployment setting
`config.toml` sets `verify_jwt = false` for these functions because the functions explicitly validate identity themselves. `cadet-login` must accept unauthenticated credentials, then authenticate them with Supabase Auth. Keep its own rate-limiting protections in mind before production.

## Migration preconditions
1. Back up the database schema.
2. Confirm the `profiles.must_change_password` column exists and is `boolean NOT NULL DEFAULT false`.
3. Confirm the policy names still match the live `pg_policies` inventory.
4. Confirm no additional permissive policies grant access to these tables.
5. Run migration only after review.

The migration's helper function reads the current database flag rather than JWT metadata, so changing the database flag to false closes the stale-JWT issue for these listed RLS policies.

## Test plan
1. Use only the existing dummy register row `NCC-TEST-001`.
2. Verify the Auth provider accepts the synthetic `.invalid` email alias before relying on it.
3. Have ANO create one dummy account.
4. Confirm its profile row has `must_change_password = true`.
5. Sign in and confirm the cadet cannot read protected tables.
6. Change the initial password.
7. Confirm profile flag becomes false.
8. Sign in again and confirm the cadet can access only their own permitted records.
9. Confirm ANO can still manage records.
10. Do not provision the 27 real cadets until all tests pass.

## Important implementation review note
The password-change function updates Auth password and then the database flag. If the database update fails after the Auth password succeeds, the account remains blocked by the database gate and requires ANO/operator investigation. Do not blindly retry account creation.
