const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { app } = require('../dist/app');
const { env } = require('../dist/config/env');
const { pool } = require('../dist/db/pool');

const roles = ['ADMIN', 'NGO', 'SCHOOL', 'FIELD_COORDINATOR'];
const users = new Map();
const tokens = new Map();
let server;
let baseUrl;
let schoolId;
let otherSchoolId;
let coordinatorSchoolIds;

async function request(path, { role, method = 'GET', body, token } = {}) {
  const bearer = token ?? (role ? tokens.get(role) : undefined);
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return response;
}

async function assertStatus(path, role, expected, options = {}) {
  const response = await request(path, { role, ...options });
  assert.equal(response.status, expected, `${role ?? 'ANONYMOUS'} ${options.method ?? 'GET'} ${path}`);
  return response;
}

test.before(async () => {
  const active = await pool.query(`
    SELECT DISTINCT ON (role) user_id, role
    FROM users WHERE is_active=true
    ORDER BY role, created_at
  `);
  for (const user of active.rows) users.set(user.role, user);
  for (const role of roles) {
    assert.ok(users.has(role), `Integration database needs one active ${role} account`);
    const user = users.get(role);
    tokens.set(role, jwt.sign({ role }, env.accessSecret, { subject: user.user_id, expiresIn: '5m' }));
  }

  const owned = await pool.query('SELECT school_id FROM schools WHERE user_id=$1 ORDER BY created_at LIMIT 1', [users.get('SCHOOL').user_id]);
  assert.ok(owned.rowCount, 'Integration database needs a school owned by the active SCHOOL account');
  schoolId = owned.rows[0].school_id;
  const other = await pool.query('SELECT school_id FROM schools WHERE school_id<>$1 ORDER BY created_at LIMIT 1', [schoolId]);
  otherSchoolId = other.rows[0]?.school_id;
  const assignments = await pool.query('SELECT school_id FROM field_coordinator_schools WHERE coordinator_user_id=$1', [users.get('FIELD_COORDINATOR').user_id]);
  coordinatorSchoolIds = new Set(assignments.rows.map((row) => row.school_id));

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('authentication rejects absent, malformed, expired, and unknown-user tokens', async () => {
  assert.equal((await request('/api/v1/session')).status, 401);
  assert.equal((await request('/api/v1/session', { token: 'not-a-jwt' })).status, 401);
  const expired = jwt.sign({ role: 'ADMIN' }, env.accessSecret, { subject: users.get('ADMIN').user_id, expiresIn: -1 });
  assert.equal((await request('/api/v1/session', { token: expired })).status, 401);
  const unknownUser = jwt.sign({ role: 'ADMIN' }, env.accessSecret, { subject: '00000000-0000-4000-8000-000000000001', expiresIn: '5m' });
  assert.equal((await request('/api/v1/session', { token: unknownUser })).status, 401);
});

test('role matrix protects admin, NGO, school, and coordinator modules', async () => {
  const matrix = [
    ['/api/v1/users?page=1&page_size=1', { ADMIN: 200, NGO: 403, SCHOOL: 403, FIELD_COORDINATOR: 403 }],
    ['/api/v1/organizations?page=1&page_size=1', { ADMIN: 200, NGO: 403, SCHOOL: 403, FIELD_COORDINATOR: 403 }],
    ['/api/v1/audit-logs?page=1&page_size=1', { ADMIN: 200, NGO: 403, SCHOOL: 403, FIELD_COORDINATOR: 403 }],
    ['/api/v1/weight-configs?page=1&page_size=1', { ADMIN: 200, NGO: 403, SCHOOL: 403, FIELD_COORDINATOR: 403 }],
    ['/api/v1/admin/tasks?page=1&page_size=1', { ADMIN: 200, NGO: 403, SCHOOL: 403, FIELD_COORDINATOR: 403 }],
    ['/api/v1/field-coordinator/tasks?page=1&page_size=1', { ADMIN: 403, NGO: 403, SCHOOL: 403, FIELD_COORDINATOR: 200 }],
    ['/api/v1/assessments?page=1&page_size=1', { ADMIN: 200, NGO: 403, SCHOOL: 403, FIELD_COORDINATOR: 200 }],
    ['/api/v1/direct-requirements?page=1&page_size=1', { ADMIN: 200, NGO: 200, SCHOOL: 403, FIELD_COORDINATOR: 200 }],
    ['/api/v1/reports/summary', { ADMIN: 200, NGO: 200, SCHOOL: 403, FIELD_COORDINATOR: 403 }],
    ['/api/v1/reports/coverage', { ADMIN: 200, NGO: 403, SCHOOL: 403, FIELD_COORDINATOR: 403 }],
  ];
  for (const [path, expectedByRole] of matrix) {
    for (const role of roles) await assertStatus(path, role, expectedByRole[role]);
  }
});

test('school details are limited to the owning school account', async () => {
  assert.equal((await assertStatus(`/api/v1/schools/${schoolId}`, 'SCHOOL', 200)).status, 200);
  if (otherSchoolId) await assertStatus(`/api/v1/schools/${otherSchoolId}`, 'SCHOOL', 403);
  await assertStatus(`/api/v1/schools/${schoolId}`, 'NGO', 403);
});

test('school directory is scoped by role and omits private fields for NGOs', async () => {
  const schoolResponse = await assertStatus('/api/v1/schools?page=1&page_size=100', 'SCHOOL', 200);
  const schoolRows = (await schoolResponse.json()).data;
  assert.ok(schoolRows.every((row) => row.school_id === schoolId));

  const coordinatorResponse = await assertStatus('/api/v1/schools?page=1&page_size=100', 'FIELD_COORDINATOR', 200);
  const coordinatorRows = (await coordinatorResponse.json()).data;
  assert.ok(coordinatorRows.every((row) => coordinatorSchoolIds.has(row.school_id)));

  const ngoResponse = await assertStatus('/api/v1/schools?page=1&page_size=100', 'NGO', 200);
  const ngoRows = (await ngoResponse.json()).data;
  assert.ok(ngoRows.every((row) => row.verification_status === 'VERIFIED'));
  for (const row of ngoRows) {
    for (const privateField of ['user_id', 'address', 'contact_person', 'contact_phone', 'latitude', 'longitude']) {
      assert.equal(Object.hasOwn(row, privateField), false, `NGO school rows must omit ${privateField}`);
    }
  }
});

test('requirement list data is scoped to the current school and coordinator assignments', async () => {
  const schoolResponse = await assertStatus('/api/v1/requirements?page=1&page_size=100', 'SCHOOL', 200);
  const schoolRows = (await schoolResponse.json()).data;
  assert.ok(schoolRows.every((row) => row.school_id === schoolId));

  const coordinatorResponse = await assertStatus('/api/v1/requirements?page=1&page_size=100', 'FIELD_COORDINATOR', 200);
  const coordinatorRows = (await coordinatorResponse.json()).data;
  assert.ok(coordinatorRows.every((row) => coordinatorSchoolIds.has(row.school_id)));

  const ngoResponse = await assertStatus('/api/v1/requirements?page=1&page_size=100', 'NGO', 200);
  const ngoRows = (await ngoResponse.json()).data;
  if (ngoRows.length) {
    const ids = ngoRows.map((row) => row.school_id);
    const verified = await pool.query(`
      SELECT s.school_id
      FROM schools s
      WHERE s.school_id = ANY($1::uuid[]) AND s.verification_status='VERIFIED'
        AND EXISTS (SELECT 1 FROM assessments a WHERE a.school_id=s.school_id AND a.status='VERIFIED')
    `, [ids]);
    assert.equal(verified.rowCount, new Set(ids).size, 'NGO results must be verified schools with a verified assessment');
  }
});

test('reading a requirement detail does not change its workflow state', async () => {
  const candidate = await pool.query(`
    SELECT r.requirement_id,r.status,r.version
    FROM requirements r JOIN schools s USING(school_id)
    WHERE r.status='OPEN' AND s.verification_status='VERIFIED'
      AND EXISTS (SELECT 1 FROM assessments a WHERE a.school_id=s.school_id AND a.status='VERIFIED')
    ORDER BY r.created_at LIMIT 1
  `);
  if (!candidate.rowCount) return;

  const before = candidate.rows[0];
  await assertStatus(`/api/v1/requirements/${before.requirement_id}`, 'NGO', 200);
  const after = await pool.query('SELECT status,version FROM requirements WHERE requirement_id=$1', [before.requirement_id]);
  assert.equal(after.rows[0].status, before.status);
  assert.equal(after.rows[0].version, before.version);
});

test('paged modules return stable response shapes and reject invalid page boundaries', async () => {
  const paths = [
    ['/api/v1/schools?page=1&page_size=5', 'ADMIN'],
    ['/api/v1/assessments?page=1&page_size=5', 'ADMIN'],
    ['/api/v1/requirements?page=1&page_size=5', 'ADMIN'],
    ['/api/v1/direct-requirements?page=1&page_size=5', 'ADMIN'],
    ['/api/v1/users?page=1&page_size=5', 'ADMIN'],
    ['/api/v1/organizations?page=1&page_size=5', 'ADMIN'],
    ['/api/v1/audit-logs?page=1&page_size=5', 'ADMIN'],
    ['/api/v1/admin/tasks?page=1&page_size=5', 'ADMIN'],
    ['/api/v1/field-coordinator/tasks?page=1&page_size=5', 'FIELD_COORDINATOR'],
  ];
  for (const [path, role] of paths) {
    const response = await assertStatus(path, role, 200);
    const value = await response.json();
    assert.ok(Array.isArray(value.data), `${path} must contain data[]`);
    assert.ok(Number.isInteger(value.page));
    assert.ok(Number.isInteger(value.page_size));
    assert.ok(Number.isInteger(value.total_count));
  }
  await assertStatus('/api/v1/schools?page=0', 'ADMIN', 400);
  await assertStatus('/api/v1/requirements?page=1&page_size=0', 'ADMIN', 400);
  await assertStatus('/api/v1/users?page=-1', 'ADMIN', 400);
});

test('write validation and role failures return client errors before any data change', async () => {
  for (const role of roles) {
    await assertStatus('/api/v1/users', role, role === 'ADMIN' ? 400 : 403, { method: 'POST', body: {} });
    await assertStatus('/api/v1/requirements/00000000-0000-4000-8000-000000000001/accept', role, role === 'NGO' ? 400 : 403, { method: 'POST', body: {} });
    await assertStatus('/api/v1/requirements/00000000-0000-4000-8000-000000000001/status', role, ['ADMIN', 'NGO'].includes(role) ? 400 : 403, { method: 'POST', body: {} });
  }
  await assertStatus('/api/v1/resource-categories/00000000-0000-4000-8000-000000000001', 'ADMIN', 400, { method: 'PATCH', body: {} });
  await assertStatus('/api/v1/assessments/00000000-0000-4000-8000-000000000001/verify', 'ADMIN', 400, { method: 'PATCH', body: {} });
});

test('detail endpoints distinguish missing records from forbidden access', async () => {
  const missing = '00000000-0000-4000-8000-000000000001';
  await assertStatus(`/api/v1/requirements/${missing}`, 'ADMIN', 404);
  await assertStatus(`/api/v1/schools/${missing}`, 'ADMIN', 404);
  await assertStatus(`/api/v1/reports/school/${missing}/history`, 'ADMIN', 404);
  await assertStatus(`/api/v1/admin/tasks/${missing}`, 'ADMIN', 404);
    // Detail lookup intentionally returns 403 for both missing and unassigned
    // tasks so coordinators cannot enumerate task IDs.
    await assertStatus(`/api/v1/field-coordinator/tasks/${missing}`, 'FIELD_COORDINATOR', 403);
});
