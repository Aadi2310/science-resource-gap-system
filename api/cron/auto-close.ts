import type { IncomingMessage, ServerResponse } from 'node:http';
import { env } from '../../backend/src/config/env';
import { pool, inTransaction } from '../../backend/src/db/pool';
import { closeCompletedRequirements } from '../../backend/src/jobs/auto-close';
import { isAuthorizedCron } from '../../backend/src/jobs/cron-auth';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed.' }));
    return;
  }

  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) {
    res.statusCode = 503;
    res.end(JSON.stringify({ error: 'Scheduled job secret is not configured.' }));
    return;
  }
  if (!isAuthorizedCron(req.headers.authorization, secret)) {
    res.statusCode = 401;
    res.end(JSON.stringify({ error: 'Unauthorized.' }));
    return;
  }

  try {
    const closed = await inTransaction((client) => closeCompletedRequirements(client, env.autoCloseDays));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ status: 'ok', closed }));
  } catch (error) {
    console.error('Scheduled requirement auto-close failed:', error instanceof Error ? error.message : 'unknown error');
    res.statusCode = 500;
    res.end(JSON.stringify({ error: 'Scheduled maintenance failed.' }));
  }
}
