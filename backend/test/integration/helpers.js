/**
 * Shared helpers for the integration tests. Everything goes through the
 * HTTP API of the server that run.js started; nothing reads the database.
 *
 * Each test file builds its own classes and users with unique names, so
 * the files don't depend on each other or on the order they run in.
 */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const BASE = process.env.TEST_BASE_URL;
if (!BASE) {
  throw new Error('TEST_BASE_URL is not set. Run these through "npm test" (backend/test/integration/run.js).');
}

// The administrator created by prisma/seed.js
const SEED_ADMIN = { email: 'jxbvcs@rit.edu', password: 'changeme' };

const unique = (prefix = 'it') => `${prefix}-${crypto.randomBytes(4).toString('hex')}`;

/** One API call. Returns { status, body, headers }; never throws on an HTTP error. */
async function api(method, path, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload });
  const text = await res.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch (err) { /* not JSON */ }
  return { status: res.status, body: parsed, headers: res.headers };
}

const get = (path, token) => api('GET', path, { token });
const post = (path, token, body) => api('POST', path, { token, body });
const put = (path, token, body) => api('PUT', path, { token, body });

/** Asserts a 200 and returns the body. */
function ok(res, what = 'request') {
  assert.equal(res.status, 200, `${what}: expected 200, got ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
  return res.body;
}

/** Asserts the request was turned away (403 or 404), never answered. */
function refused(res, what = 'request') {
  assert.ok(
    res.status === 403 || res.status === 404,
    `${what}: expected to be refused, got ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`
  );
}

async function login(email, password) {
  const res = await post('/api/auth/login', null, { email, password });
  ok(res, `login as ${email}`);
  return { token: res.body.token, user: res.body.user };
}

let adminSession;
async function admin() {
  if (!adminSession) adminSession = await login(SEED_ADMIN.email, SEED_ADMIN.password);
  return adminSession;
}

/** Creates a teacher account and logs in as them. */
async function createTeacher() {
  const { token } = await admin();
  const email = `${unique('teacher')}@example.com`;
  const password = unique('pw');
  const created = ok(await post('/api/users', token, {
    email, password, first_name: 'Terry', last_name: unique('Teacher'), role: 'teacher', sendWelcomeEmail: false
  }), 'create teacher');
  const session = await login(email, password);
  return { ...session, id: created.id, email, password };
}

const FUTURE = '2099-01-01T23:59';

/** Creates a phase-based class owned by whoever `token` belongs to. */
async function createPhaseClass(token, overrides = {}) {
  return ok(await post('/api/classes', token, {
    name: unique('Phase Class'),
    semester: 'Test Term',
    evaluation_mode: 'phases',
    num_phases: 2,
    has_final_evaluation: 1,
    due_date_timezone: 'America/New_York',
    phase_due_dates: { 1: FUTURE, 2: FUTURE, 0: FUTURE }, // 0 is the final evaluation
    min_comment_words: 0,
    allow_late: 0,
    include_self_eval: 0,
    assignments: [],
    ...overrides
  }), 'create phase class');
}

/** Creates an assignment-based class with one assignment (peer + audience). */
async function createAssignmentClass(token, overrides = {}) {
  return ok(await post('/api/classes', token, {
    name: unique('Assignment Class'),
    semester: 'Test Term',
    evaluation_mode: 'assignments',
    num_phases: 0,
    has_final_evaluation: 0,
    due_date_timezone: 'America/New_York',
    min_comment_words: 0,
    allow_late: 0,
    include_self_eval: 0,
    assignments: [{ name: 'Presentation 1', due_date: FUTURE, eval_types: ['peer', 'audience'] }],
    ...overrides
  }), 'create assignment class');
}

/**
 * Enrolls students through the CSV upload, the way instructors do.
 * `groups` maps a group name to how many students it gets. Returns the
 * students (id, email, group, token) in upload order, each logged in.
 */
async function enrollStudents(token, classId, groups) {
  const rows = [];
  for (const [group, count] of Object.entries(groups)) {
    for (let i = 0; i < count; i++) {
      const tag = unique('s');
      rows.push({ email: `${tag}@example.com`, first: `First${rows.length}`, last: `Last-${tag}`, id: unique('uid'), group });
    }
  }
  const csv = ['email,first_name,last_name,university_id,group']
    .concat(rows.map(r => `${r.email},${r.first},${r.last},${r.id},${r.group}`))
    .join('\n');

  const form = new FormData();
  form.append('file', new Blob([csv], { type: 'text/csv' }), 'students.csv');
  form.append('send_emails', 'false');
  const upload = ok(await api('POST', `/api/classes/${classId}/upload-students`, { token, form }), 'upload students');
  assert.equal(upload.created, rows.length, 'every uploaded student is created');
  assert.deepEqual(upload.errors, [], 'upload reports no errors');

  const roster = ok(await get(`/api/classes/${classId}/students`, token), 'class roster');
  const students = [];
  for (const row of rows) {
    const enrolled = roster.find(s => s.email === row.email);
    assert.ok(enrolled, `${row.email} is on the roster`);
    // A new student's first password is their university id
    const session = await login(row.email, row.id);
    students.push({ id: enrolled.id, email: row.email, group: row.group, password: row.id, token: session.token, user: session.user });
  }
  return students;
}

const phaseEvaluation = (classId, phase, evaluateeId, extra = {}) => ({
  class_id: classId,
  phase,
  evaluatee_id: evaluateeId,
  contribution: 4,
  communication: 5,
  reliability: 4,
  quality_of_work: 3,
  collaboration: 5,
  score: 90,
  comments: 'Did a fair share of the work and kept everyone informed.',
  ...extra
});

module.exports = {
  BASE, SEED_ADMIN, FUTURE,
  unique, api, get, post, put, ok, refused,
  login, admin, createTeacher,
  createPhaseClass, createAssignmentClass, enrollStudents, phaseEvaluation
};
