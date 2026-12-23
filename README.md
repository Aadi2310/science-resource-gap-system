# Science Resource Gap Assessment System

A role-based portal for recording science resource gaps in schools, prioritizing requirements, and coordinating interventions. Production builds use the live API. Mock data is available in development when explicitly selected.

## Requirements

- Node.js 24 (the version used by CI)
- A PostgreSQL database, such as Supabase
- The Supabase root CA certificate for verified remote database TLS

Redis is not required. Local requirement auto-closure runs hourly in-process. Vercel runs the same job through a protected daily Cron at 03:00 UTC, using a PostgreSQL advisory lock to prevent overlapping executions.

## Local setup

Install dependencies from the repository root:

```sh
npm ci
npm ci --prefix backend
npm ci --prefix frontend
```

Create the backend environment file from the example:

```powershell
Copy-Item backend/.env.example backend/.env
```

Set `DATABASE_URL`, unique `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values, and the appropriate `CORS_ORIGIN`. For a remote Supabase database, download the root certificate from **Supabase Dashboard → Database Settings**, save it as `backend/certs/supabase-root-ca.crt`, and set:

```env
DATABASE_SSL_CA_PATH=certs/supabase-root-ca.crt
```

Remote PostgreSQL connections always verify the server certificate. Production requires `DATABASE_SSL_CA_PATH`; do not disable TLS verification to work around a connection error. See [Supabase's PostgreSQL connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres).

Create the frontend environment file:

```powershell
Copy-Item frontend/.env.example frontend/.env
```

Keep `VITE_API_MODE=live` and `VITE_API_BASE_URL=/api/v1` for the real backend. `API_PROXY_TARGET` should point to the backend during local development.

Run database migrations, then start both services:

```sh
npm run migrate --prefix backend
npm run dev
```

The frontend is at [http://localhost:5173](http://localhost:5173). The API is at [http://localhost:3000](http://localhost:3000); `/ready` returns `200` when PostgreSQL is reachable.

Create the first administrator with `npm run seed:admin --prefix backend`; set the `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` variables first. Live mode does not have shared demo credentials. Create or reset other users through the application’s account-management workflow.

## Features

- School profiles, assessments, resource gap analysis, and prioritized requirements
- NGO intervention workflows, reports, and audit history
- Role-based access for schools, NGOs, administrators, and field coordinators
- Administrator task assignment and field coordinator task lifecycle management
- Automatic close after the school confirmation window (hourly locally; daily on Vercel)

### Profile workflows

| Profile | Main activities |
| --- | --- |
| School Official | Maintain the school profile, record and submit assessments, review gaps, and confirm or dispute completed interventions. |
| Field Coordinator | Record assessments for assigned schools, monitor submissions, review school gaps, and manage assigned tasks. |
| NGO | Review verified requirements and priorities, accept work, and record intervention progress and feedback. |
| Admin | Verify or reject submitted assessments, manage accounts and scoring settings, assign field tasks, and review reports. |

An assessment owner submits a draft for Admin verification. Verified assessments feed gap calculations and priority scoring. School confirmation can close a completed requirement or raise a dispute for Admin review.

### Live analytics

Dashboards, Gap Analysis, Reports, and Priority Rankings refresh their data every 60 seconds while the page is visible. Returning to a visible tab also triggers a refresh.

- School views use the linked school’s assessment history. Draft and submitted figures can appear as previews when no verified assessment exists.
- Admin and Field Coordinator views can select schools from their available directory. Coordinator views use assigned-school records and task updates.
- NGO views show available verified requirements and their intervention activity.
- Official gap quantities use `max(required quantity - functional quantity, 0)`. A resource with enough functional units is classified as adequate.

## Tests and builds

```sh
npm run build
npm test
npm run test:coverage
npm run test:integration
```

The integration suite uses the configured Supabase database and performs read-only checks. It needs network access and a trusted CA certificate. To run browser checks, start the application with `npm run dev`, then run:

```sh
npm run test:e2e
```

The browser suite checks the live-mode login screen and unauthenticated route handling. GitHub Actions runs the build, unit tests, and browser tests on pushes and pull requests.

## Deployment

1. Configure the backend environment with `NODE_ENV=production`, `DATABASE_URL`, both JWT secrets, `DATABASE_SSL_CA_PATH`, and the production `CORS_ORIGIN`.
2. Store the Supabase certificate and secrets in the hosting provider; do not commit `.env` files or certificate files.
3. Run `npm run migrate --prefix backend` against the target database before starting the backend.
4. Build with `npm run build`. Deploy the backend from `backend/dist` and serve the frontend from `frontend/dist`.
5. Route `/api/v1` from the frontend origin to the backend, or set `VITE_API_BASE_URL` to the API origin and configure CORS accordingly.
6. Verify the deployed backend’s `/ready` endpoint returns `200`.

For the detailed TLS setup and readiness behavior, see [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md).

### Vercel

The root build compiles both packages. The repository's `vercel.json` makes Vercel install dependencies from all three lockfiles, including the backend's TypeScript build dependency, and serves the frontend from `frontend/dist`. Keep the Vercel Build Command as `npm run build`.

The root `api/[...path].ts` entry deploys the Express API as a Vercel Function at the same origin. The frontend defaults to `/api/v1`, so login and API calls use this function without a separate API URL. Add these backend variables in Vercel Project Settings → Environment Variables for Production (and Preview if needed): `DATABASE_URL`, `DATABASE_SSL_CA` (the full Supabase root CA PEM), `JWT_ACCESS_SECRET`, and `JWT_REFRESH_SECRET`. Set `NODE_ENV=production`; generate distinct JWT secrets of at least 32 characters. `PORT` is not needed on Vercel. Keep the database URL and JWT secrets server-side; do not use `VITE_` names for them. Redeploy after adding or changing variables.

For Vercel, set `DATABASE_URL` to Supabase Dashboard → Connect → Transaction pooler (port 6543). Supabase direct database endpoints are IPv6-only unless the project has IPv4 enabled, while Vercel functions use IPv4. Set `CRON_SECRET` in Vercel Production to a random, header-safe secret of at least 16 characters. Vercel calls the protected `/api/cron/auto-close` endpoint daily; the endpoint returns 503 until the secret is configured. The local Node server continues to use its hourly in-process scheduler.
