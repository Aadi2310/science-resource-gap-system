const test = require('node:test');
const assert = require('node:assert/strict');
const { closeCompletedRequirements } = require('../../dist/jobs/auto-close');
const { isAuthorizedCron } = require('../../dist/jobs/cron-auth');

test('cron authorization requires the configured bearer secret', () => {
  assert.equal(isAuthorizedCron(undefined, 'a-secret-value'), false);
  assert.equal(isAuthorizedCron('Bearer wrong-secret', 'a-secret-value'), false);
  assert.equal(isAuthorizedCron('Bearer a-secret-value', undefined), false);
  assert.equal(isAuthorizedCron('Bearer a-secret-value', 'a-secret-value'), true);
});

test('automatic closure skips work when another API instance owns the PostgreSQL advisory lock', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [{ acquired: false }] };
    },
  };

  await closeCompletedRequirements(client, 14);

  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /pg_try_advisory_xact_lock/);
});

test('automatic closure queries only overdue completed requirements after acquiring the lock', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('pg_try_advisory_xact_lock')) return { rows: [{ acquired: true }] };
      return { rows: [] };
    },
  };

  await closeCompletedRequirements(client, 14);

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].params, [14]);
  assert.match(calls[1].sql, /status = 'COMPLETED'/);
  assert.match(calls[1].sql, /FOR UPDATE SKIP LOCKED/);
});
