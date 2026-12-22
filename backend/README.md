# Science Resource Gap API

Backend-only implementation of the API described in `Technical_Specification_Science_Resource_Gap_System.docx`.

## Requirements

- Node.js 20+
- PostgreSQL 14+

Copy `.env.example` to `.env`, set independent JWT secrets and service credentials, then run `npm install`, `npm run migrate`, and `npm run dev`. Local deployments run auto-close hourly in-process. Vercel uses a protected daily Cron at 03:00 UTC; set a random, header-safe `CRON_SECRET` (at least 16 characters) in Vercel Production before deploying. Both paths use the same PostgreSQL advisory lock, so Redis is not required. Create the first administrator with `npm run seed:admin`; the script reads `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` from the environment and never exposes an admin-registration API. Sample user, school, assessment, and placeholder requirement seeders have been removed.

The API base path is `/api/v1`. Production migrations are forward-only. No frontend is included.
