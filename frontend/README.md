# Naipunnya NCC Management System — V10

## Current status
The original V10 dashboard and assets are being preserved while the frontend is prepared for Supabase integration.

The current `index.html` is still the original localStorage prototype. **It is not yet connected to Supabase and must not be used with real cadet records or passwords.** The integration files added in this branch are foundation files only; login, data synchronization, and database operations still need to be implemented and tested.

## Frontend development
Requirements: Node.js 18+ and npm.

From this `frontend` directory:

```bash
npm install
npm run dev
```

Create a local `.env` file using `.env.example` as a guide. Add the Supabase Project URL and Supabase Publishable key. Never use a Supabase service_role or secret key in frontend code or Vercel frontend environment variables.

To create a production build:

```bash
npm run build
npm run preview
```

Vite writes the production build to `dist/`.

## Supabase integration foundation
- `src/lib/supabase.js` creates the browser Supabase client only when both public environment variables are present.
- `package.json` defines Vite scripts and the Supabase JavaScript dependency.
- `vite.config.js` defines the Vite build output.

## Important security and migration notes
- Do not carry prototype passwords such as `NCC123` into production.
- Do not put service-role keys, secret keys, database passwords, or other privileged credentials in frontend files or `VITE_*` variables.
- Before real use, the existing inline prototype login and localStorage data flows must be replaced with Supabase Auth, secure Edge Functions where required, and database queries protected by reviewed Row Level Security policies.
- Test with dummy cadet accounts before entering real cadet data.
- Camera QR scanning requires a supported browser, camera permission, and HTTPS or localhost. QR libraries are currently loaded from CDNs.
