// Who may read what. Instructors are limited to the classes they teach,
// students to the classes they are enrolled in, and "view as student" to
// instructors of a class the student is in.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { get, post, put, ok, refused, admin, createTeacher, createPhaseClass, createAssignmentClass, enrollStudents, phaseEvaluation } = require('./helpers');

let owner, outsider, cls, other, assignCls, assignment, alex, blake, stranger;

before(async () => {
  owner = await createTeacher();
  outsider = await createTeacher();

  cls = await createPhaseClass(owner.token);
  [alex, blake] = await enrollStudents(owner.token, cls.id, { 'Group 1': 2 });
  ok(await post('/api/evaluations', alex.token, phaseEvaluation(cls.id, 1, blake.id)), 'Alex evaluates Blake');
  ok(await post('/api/evaluations', blake.token, phaseEvaluation(cls.id, 1, alex.id, { score: 60 })), 'Blake evaluates Alex');

  assignCls = await createAssignmentClass(owner.token);
  await enrollStudents(owner.token, assignCls.id, { 'Group 1': 2 });
  assignment = ok(await get(`/api/assignments/class/${assignCls.id}`, owner.token))[0];

  other = await createPhaseClass(outsider.token);
  [stranger] = await enrollStudents(outsider.token, other.id, { 'Group 1': 2 });
});

test('an instructor reads their own class', async () => {
  ok(await get(`/api/classes/${cls.id}`, owner.token), 'class');
  ok(await get(`/api/classes/${cls.id}/students`, owner.token), 'roster');
  ok(await get(`/api/classes/${cls.id}/groups`, owner.token), 'groups');
  assert.equal(ok(await get(`/api/evaluations/all?class_id=${cls.id}`, owner.token), 'evaluations').length, 2);
  ok(await get(`/api/assignments/evaluations/admin/${assignCls.id}`, owner.token), 'assignment report');
  const listed = ok(await get('/api/classes', owner.token), 'class list').map(c => c.id);
  assert.ok(listed.includes(cls.id) && !listed.includes(other.id), 'the class list holds only their classes');
});

test('an instructor cannot read or change a class they do not teach', async () => {
  const t = outsider.token;
  for (const path of [
    `/api/classes/${cls.id}`,
    `/api/classes/${cls.id}/students`,
    `/api/classes/${cls.id}/groups`,
    `/api/classes/${cls.id}/extensions`,
    `/api/classes/${cls.id}/config`,
    `/api/assignments/class/${assignCls.id}`,
    `/api/assignments/${assignment.id}`,
    `/api/assignments/evaluations/admin/${assignCls.id}`,
    `/api/assignments/evaluations/my/${assignCls.id}`,
    `/api/assignments/groups/${assignCls.id}`,
    `/api/assignments/eval-type/${assignment.eval_types[0].id}/schedule`,
    `/api/notifications/needs-nudge/${cls.id}?phase=1`,
    `/api/groups/my/group?class_id=${cls.id}&user_id=${alex.id}`,
    `/api/evaluations/my-evaluations?class_id=${cls.id}&user_id=${alex.id}`,
    `/api/evaluations/my-final-comments?class_id=${cls.id}&user_id=${alex.id}`
  ]) {
    refused(await get(path, t), `outsider GET ${path}`);
  }

  // Asking for another instructor's class returns nothing rather than its rows
  assert.deepEqual(ok(await get(`/api/evaluations/all?class_id=${cls.id}`, t), 'evaluations/all'), []);
  assert.deepEqual(ok(await get(`/api/evaluations/all-final-comments?class_id=${cls.id}`, t), 'all-final-comments'), []);

  refused(await put(`/api/classes/${cls.id}`, t, { name: 'Taken over', evaluation_mode: 'phases' }), 'outsider updates class');
  refused(await post(`/api/classes/${cls.id}/students`, t, { user_id: stranger.id }), 'outsider enrolls a student');
  refused(await post('/api/assignments', t, { class_id: assignCls.id, name: 'Injected', eval_types: [] }), 'outsider adds an assignment');
  assert.equal(ok(await get(`/api/classes/${cls.id}`, owner.token)).name, cls.name, 'the class is unchanged');
});

test('an instructor can view as a student of their own class only', async () => {
  const asAlex = ok(await get(`/api/evaluations/my-evaluations?class_id=${cls.id}&user_id=${alex.id}`, owner.token), 'view as Alex');
  assert.equal(asAlex.length, 1);
  assert.equal(asAlex[0].evaluatee_id, blake.id);
  ok(await get(`/api/groups/my/group?class_id=${cls.id}&user_id=${alex.id}`, owner.token), 'Alex group');

  refused(
    await get(`/api/evaluations/my-evaluations?class_id=${other.id}&user_id=${stranger.id}`, owner.token),
    'view as a student of someone else\'s class'
  );
});

test('a student reads only their own class and their own work', async () => {
  const t = alex.token;
  ok(await get(`/api/classes/${cls.id}/config`, t), 'own class config');
  ok(await get(`/api/classes/${cls.id}/instructors`, t), 'own class instructors');

  for (const path of [
    `/api/classes/${other.id}/config`,
    `/api/classes/${other.id}/instructors`,
    `/api/assignments/class/${assignCls.id}`,
    `/api/assignments/${assignment.id}`,
    `/api/assignments/evaluations/my/${assignCls.id}`,
    `/api/assignments/groups/${assignCls.id}`,
    `/api/groups/my/group?class_id=${other.id}`
  ]) {
    refused(await get(path, t), `student GET ${path} (another class)`);
  }

  for (const path of [
    '/api/users',
    '/api/classes',
    `/api/classes/${cls.id}`,
    `/api/classes/${cls.id}/students`,
    `/api/classes/${cls.id}/groups`,
    `/api/classes/${cls.id}/extensions`,
    `/api/evaluations/all?class_id=${cls.id}`,
    `/api/evaluations/all-final-comments?class_id=${cls.id}`,
    `/api/assignments/evaluations/admin/${cls.id}`,
    `/api/notifications/needs-nudge/${cls.id}?phase=1`
  ]) {
    refused(await get(path, t), `student GET ${path} (instructors only)`);
  }
});

test('a student asking to view as someone else gets their own data', async () => {
  const rows = ok(await get(`/api/evaluations/my-evaluations?class_id=${cls.id}&user_id=${blake.id}`, alex.token), 'my-evaluations');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].evaluatee_id, blake.id, 'the evaluation Alex wrote, not the one Blake wrote');
  assert.equal(rows[0].score, 90);
});

test('the administrator can read any class', async () => {
  const { token } = await admin();
  for (const id of [cls.id, other.id]) {
    ok(await get(`/api/classes/${id}/students`, token), 'roster');
    ok(await get(`/api/evaluations/all?class_id=${id}`, token), 'evaluations');
  }
  const asAlex = ok(await get(`/api/evaluations/my-evaluations?class_id=${cls.id}&user_id=${alex.id}`, token), 'admin views as Alex');
  assert.equal(asAlex.length, 1);
});
