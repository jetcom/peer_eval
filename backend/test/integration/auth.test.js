// Logging in, and what happens to requests whose token is missing, wrong
// or expired. The frontend sends users back to the login page on exactly
// these answers, so their status codes and messages are part of the API.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { get, post, ok, login, admin, createTeacher, createPhaseClass, enrollStudents, SEED_ADMIN } = require('./helpers');

test('the server is up', async () => {
  const res = await get('/api/health');
  assert.deepEqual(ok(res), { status: 'ok' });
});

test('the seeded administrator can log in', async () => {
  const { token, user } = await admin();
  assert.ok(token);
  assert.equal(user.role, 'admin');
  const me = ok(await get('/api/auth/me', token), 'auth/me');
  assert.equal(me.email, SEED_ADMIN.email);
});

test('wrong credentials are rejected', async () => {
  const wrongPassword = await post('/api/auth/login', null, { email: SEED_ADMIN.email, password: 'not-the-password' });
  assert.equal(wrongPassword.status, 401);
  const unknownUser = await post('/api/auth/login', null, { email: 'nobody@example.com', password: 'x' });
  assert.equal(unknownUser.status, 401);
});

test('a request without a token is told one is required', async () => {
  const res = await get('/api/classes');
  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'Access token required');
});

test('an invalid or expired token is refused with the message the frontend watches for', async () => {
  const garbage = await get('/api/classes', 'not-a-real-token');
  assert.equal(garbage.status, 403);
  assert.equal(garbage.body.error, 'Invalid or expired token');

  const { user } = await admin();
  const expired = jwt.sign({ id: user.id, email: user.email, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: -60 });
  const res = await get('/api/classes', expired);
  assert.equal(res.status, 403);
  assert.equal(res.body.error, 'Invalid or expired token');

  const forged = jwt.sign({ id: user.id, email: user.email, role: 'admin' }, 'some-other-secret', { expiresIn: '1h' });
  assert.equal((await get('/api/classes', forged)).status, 403);
});

test('a new student must change their password, and can', async () => {
  const teacher = await createTeacher();
  const cls = await createPhaseClass(teacher.token);
  const [student] = await enrollStudents(teacher.token, cls.id, { 'Group 1': 2 });
  assert.equal(student.user.mustChangePassword, true, 'first login asks for a password change');

  const wrong = await post('/api/auth/change-password', student.token, { currentPassword: 'wrong', newPassword: 'new-password-1' });
  assert.notEqual(wrong.status, 200, 'the current password must match');

  ok(await post('/api/auth/change-password', student.token, { currentPassword: student.password, newPassword: 'new-password-1' }), 'change password');

  const oldLogin = await post('/api/auth/login', null, { email: student.email, password: student.password });
  assert.equal(oldLogin.status, 401, 'the old password no longer works');
  const again = await login(student.email, 'new-password-1');
  assert.equal(again.user.mustChangePassword, false);
});
