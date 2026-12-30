// Logging in, and what happens to requests whose token is missing, wrong
// or expired. The frontend sends users back to the login page on exactly
// these answers, so their status codes and messages are part of the API.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { get, post, put, ok, login, admin, createTeacher, createPhaseClass, enrollStudents, unique, SEED_ADMIN } = require('./helpers');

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

test('an instructor changes their own name and password', async () => {
  const teacher = await createTeacher();

  const renamed = ok(await put('/api/auth/me', teacher.token, { first_name: '  Robin ', last_name: 'Renamed' }), 'update name');
  assert.equal(renamed.first_name, 'Robin');
  assert.equal(renamed.name, 'Robin Renamed');
  assert.equal(ok(await get('/api/auth/me', teacher.token)).last_name, 'Renamed');
  assert.equal((await put('/api/auth/me', teacher.token, { first_name: '', last_name: 'X' })).status, 400);

  const tooShort = await post('/api/auth/change-password', teacher.token, { currentPassword: 'anything', newPassword: 'abc' });
  assert.equal(tooShort.status, 400, 'a short new password is rejected by the server');
  const wrong = await post('/api/auth/change-password', teacher.token, { currentPassword: 'not-it', newPassword: 'a-new-password' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error, 'Current password is incorrect');

  ok(await post('/api/auth/change-password', teacher.token, { currentPassword: teacher.password, newPassword: 'a-new-password' }), 'change password');
  assert.equal((await post('/api/auth/login', null, { email: teacher.email, password: teacher.password })).status, 401);
  await login(teacher.email, 'a-new-password');
});

test('a student cannot rename themself', async () => {
  const teacher = await createTeacher();
  const cls = await createPhaseClass(teacher.token);
  const [student] = await enrollStudents(teacher.token, cls.id, { 'Group 1': 2 });
  assert.equal((await put('/api/auth/me', student.token, { first_name: 'New', last_name: 'Name' })).status, 403);
});

test('opening the approve link from the admin email does not approve; confirming does', async () => {
  // Mail scanners open every link in a message, so the link itself must
  // not change anything. Only the confirmation button's POST approves.
  const email = `${unique('pending')}@example.com`;
  const password = unique('pw');
  const registered = ok(await post('/api/auth/register-instructor', null, {
    email, password, first_name: 'Pat', last_name: 'Pending', university: 'Test University', department: 'Testing'
  }), 'register instructor');
  const id = registered.user.id;

  const reviewToken = jwt.sign({ userId: id, purpose: 'instructor-review' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const link = `/api/users/${id}/approve-teacher-email?token=${encodeURIComponent(reviewToken)}`;

  const opened = await get(link);
  assert.equal(opened.status, 200);
  assert.match(opened.body, /Approve Instructor/);
  const stillPending = await post('/api/auth/login', null, { email, password });
  assert.equal(stillPending.status, 403);
  assert.equal(stillPending.body.pending, true);

  const forged = jwt.sign({ userId: id, purpose: 'instructor-review' }, 'some-other-secret', { expiresIn: '1h' });
  assert.equal((await post(`/api/users/${id}/approve-teacher-email?token=${encodeURIComponent(forged)}`)).status, 400);
  assert.equal((await post('/api/auth/login', null, { email, password })).status, 403);

  const confirmed = await post(link);
  assert.equal(confirmed.status, 200);
  assert.match(confirmed.body, /Instructor Approved/);
  const session = await login(email, password);
  assert.equal(session.user.role, 'teacher');
});
