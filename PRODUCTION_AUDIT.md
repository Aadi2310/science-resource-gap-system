# Production Audit and Remediation Record

## Executive summary

The application has a clear small-project architecture and builds successfully. This audit fixed two role/data integrity defects, added baseline HTTP security headers and a Vercel-routable health endpoint, removed fabricated live dashboard content in the preceding change, and made the browser test command self-start its frontend server.

The system is **not fully production-verified**. Database-backed integration tests now pass from this workspace, but Vercel's live database connection and scheduled execution still need verification after deployment configuration. Browser tokens remain accessible to JavaScript, and public authentication endpoints have no distributed rate limiter.

## Architecture overview

- **Frontend:** React 18, TypeScript, Vite, React Router, and Recharts. Route-level lazy loading is used. The API client selects live mode by default and has a separately gated mock implementation.
- **API:** Express and TypeScript. Modules cover authentication, schools and assessments, requirements, administration, reports, and task assignment. Zod validates request bodies and parameters.
- **Persistence:** PostgreSQL through `pg`, configured for Supabase. Migrations define users, schools, organisations, assessments, resource inventory, calculated gaps and priority scores, requirements, audit events, and tasks. Production TLS certificate verification is enabled.
- **Deployment:** Vercel serves the static frontend and routes `/api/v1/*` through `api/index.ts` to the Express app. The local `backend/src/server.ts` starts an hourly in-process job; the Vercel function entry point does not.
- **Tests:** Node unit tests, database-backed integration tests, and Playwright browser tests exist. There is no checked-in CI workflow.

## Findings and remediation

| Priority | Finding and evidence | Status / action |
| --- | --- | --- |
| P1 | `GET /schools` previously returned every school, including contact details, to every authenticated role. | **Fixed.** School users now see their own school, field coordinators see assigned schools, and NGOs see verified schools with a reduced public field set. Filters and count queries use the same scope. |
| P1 | Opening an NGO requirement detail previously changed `OPEN` to `UNDER_REVIEW` in a GET handler and incremented its version. | **Fixed.** Detail reads no longer mutate workflow state. Explicit accept/status actions remain responsible for changes. |
| P1 | Supabase direct database host `db.xhrkxsssewrirmatpcea.supabase.co` resolves to IPv6 only, which is incompatible with Vercel's IPv4 database connections unless IPv4 is enabled on the project. | **Code guidance added; deployment setting remains external.** Use Supabase Dashboard → Connect → Transaction pooler (port 6543) in Vercel `DATABASE_URL`, or enable the paid IPv4 add-on. Integration tests passed from this workspace. |
| P1 | Vercel's `api/index.ts` imports the Express app but does not call `startBackgroundJobs()`. | **Fixed in code; configuration pending.** Added protected `/api/cron/auto-close` and a daily Vercel Cron schedule. Set a random `CRON_SECRET` in Vercel Production and deploy before relying on scheduled closure. |
| P2 | Access and refresh JWTs are stored in browser `localStorage`, making them readable by any successful same-origin script injection. | **Unresolved security debt.** There is no unsafe HTML rendering found in this pass, but `HttpOnly` cookie sessions would reduce token theft risk and require a deliberate API/client contract migration. |
| P2 | Login and public registration do not have application-level rate limiting. | **Unresolved.** A per-process limiter is not reliable across Vercel instances. Configure a supported edge/WAF limit or approve a shared limiter design. |
| P2 | Excel import provisions accounts with one shared `SCHOOL_IMPORT_PASSWORD` and marks imported schools `VERIFIED`. | **Needs a product decision.** Changing this safely requires an account invitation/password reset process and agreement on whether workbook provenance is sufficient for verification. The importer was not run. |
| P2 | Audit and maintenance logging uses plain process output; backup/restore procedures and monitoring are not represented in the repository. | **Not verifiable from this workspace.** Configure provider backups, retention, alerts, and a tested restore procedure. |
| P2 | No GitHub Actions workflow is checked in. | **Not added.** Unit/build/E2E commands work locally; integration tests require a database and active users. A CI workflow should run unit/build/E2E and run integration only against an isolated test database. |
| P3 | Playwright tests previously required a separately running Vite server. | **Fixed.** `frontend/playwright.config.ts` now starts and reuses the Vite server automatically. |
| P3 | API responses lacked baseline browser security headers and Vercel had no `/api/v1/health` path. | **Fixed.** Added no-sniff, frame denial, referrer, permissions, opener, and production HSTS headers, plus `/api/v1/health`. No CSP was added because the current chart/UI uses inline style attributes and needs a reviewed CSP migration. |

## Changes in this audit pass

- Scoped `/schools` directory results by role and limited NGO fields.
- Removed state changes from requirement detail GET requests.
- Added baseline response security headers and an API health endpoint usable through the Vercel adapter.
- Added integration assertions for directory scoping, private fields, health headers, and read-only requirement details.
- Configured Playwright to start the frontend server automatically.
- Earlier in this work, removed backend sample/placeholder seeders and live-view demo fallbacks, and improved stale assessment-date conflict messaging.

No database schema migration or production-data mutation was performed.

## Verification evidence

- `npm run build`: passed for backend and frontend after the changes.
- `npm test` in `backend`: **13 passed, 0 failed**.
- `npm run test:e2e` in `frontend`: **2 passed, 0 failed**.
- `npm audit --audit-level=low` in root, backend, and frontend: **0 known vulnerabilities** in each dependency tree at audit time.
- `npm run test:integration` in `backend`: **16 passed, 0 failed** with network access. This verifies the configured integration database reachable from this workspace, not the deployed Vercel environment.
- Live Vercel deployment, Vercel environment settings, backups, and scheduler execution were not verified.

## Production readiness assessment

The production build, backend unit suite, frontend smoke flows, and database-backed role/workflow suite pass. Production readiness remains **unconfirmed** until Vercel uses the Supabase Transaction pooler (or an enabled IPv4 endpoint), `CRON_SECRET` is configured, and the deployed schedule is observed. Token storage, authentication abuse controls, import credential policy, backups, and monitoring also need explicit operational decisions and verification.

## Next steps

1. Set Vercel `DATABASE_URL` to the shared Supabase Transaction pooler connection string and verify TLS from a deployed function.
2. Set `CRON_SECRET` in Vercel Production, deploy, then confirm `/api/cron/auto-close` appears and succeeds in Vercel's Cron view.
3. Verify Vercel health and core live workflows after deployment.
4. Plan an HttpOnly-cookie session migration and distributed login/registration abuse limits.
5. Define the school import invitation and verification policy; test backup restoration and configure monitoring.
