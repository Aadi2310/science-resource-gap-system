import { Pool } from 'pg';
import fs from 'node:fs';
import { env } from '../config/env';

const isRemote = env.databaseUrl.includes('supabase.co') || env.databaseUrl.includes('sslmode=') || !env.databaseUrl.includes('localhost');
const caPath = process.env.DATABASE_SSL_CA_PATH;
const ca = process.env.DATABASE_SSL_CA ?? (caPath ? fs.readFileSync(caPath, 'utf8') : undefined);
if (isRemote && env.nodeEnv === 'production' && !ca) {
  throw new Error('Set DATABASE_SSL_CA or DATABASE_SSL_CA_PATH to the Supabase root certificate for verified production database TLS');
}
// node-postgres replaces the explicit `ssl` object when the connection string
// contains sslmode/sslrootcert/sslcert/sslkey. Strip those URL options so the
// verified CA configuration below remains active, including for Supabase URIs
// copied with `?sslmode=require`.
function connectionStringWithoutSslOptions(value: string): string {
  const url = new URL(value);
  const sslOptions = new Set(['sslmode', 'sslrootcert', 'sslcert', 'sslkey']);
  for (const key of [...url.searchParams.keys()]) {
    if (sslOptions.has(key.toLowerCase())) url.searchParams.delete(key);
  }
  return url.toString();
}

const ssl = isRemote
  ? {
      // Verify the remote server in every environment. Configure the Supabase
      // root CA with DATABASE_SSL_CA_PATH if it is not in the host trust store.
      rejectUnauthorized: true,
      ...(ca ? { ca } : {}),
    }
  : undefined;
export const pool = new Pool({
  connectionString: connectionStringWithoutSslOptions(env.databaseUrl),
  // Serverless instances should keep a very small client pool. Supabase's
  // transaction pooler handles sharing across Vercel instances; opening 20
  // client sockets per instance adds cold-start latency and can exhaust it.
  max: process.env.VERCEL ? 1 : 20,
  ...(process.env.VERCEL ? { allowExitOnIdle: true } : {}),
  ssl,
});

export async function inTransaction<T>(fn: (client: import('pg').PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
