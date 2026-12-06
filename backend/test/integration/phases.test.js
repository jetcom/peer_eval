// A phase-based class from start to finish: an instructor sets it up,
// students submit phase and final evaluations, and the instructor's
// dashboard endpoints report exactly what was submitted.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { get, post, put, ok, admin, createTeacher, createPhaseClass, enrollStudents, phaseEvaluation } = require('./helpers');

let teacher, cls, students, alex, blake, casey, devon;

before(async () => {
  teacher = await createTeacher();
  cls = await createPhaseClass(teacher.token);
  students = await enrollStudents(teacher.token, cls.id, { 'Group 1': 3, 'Group 2': 2 });
  [alex, blake, casey, devon] = students;
});

const needsNudge = async (phase) =>
  ok(await get(`/api/notifications/needs-nudge/${cls.id}?phase=${phase}`, teacher.token), 'needs-nudge')
    .students.map(s => s.id);

const setSelfEvaluation = async (on) => ok(await put(`/api/classes/${cls.id}`, teacher.token, {
  name: cls.name, semester: 'Test Term', evaluation_mode: 'phases', num_phases: 2,
  has_final_evaluation: 1, show_groups: 1, include_self_eval: on ? 1 : 0
}), 'update class');

test('the upload creates the groups and enrolls everyone', async () => {
  const groups = ok(await get(`/api/classes/${cls.id}/groups`, teacher.token), 'class groups');
  assert.deepEqual(groups.map(g => g.name).sort(), ['Group 1', 'Group 2']);
  assert.deepEqual(groups.map(g => g.members.length).sort(), [2, 3]);
  const roster = ok(await get(`/api/classes/${cls.id}/students`, teacher.token), 'roster');
  assert.equal(roster.filter(s => s.role === 'student').length, 5);
});

test('a student sees their class and their group', async () => {
  const enrolled = ok(await get('/api/classes/my/enrolled', alex.token), 'my classes');
  assert.deepEqual(enrolled.map(c => c.id), [cls.id]);

  const group = ok(await get(`/api/groups/my/group?class_id=${cls.id}`, alex.token), 'my group');
  assert.equal(group.name, 'Group 1');
  assert.deepEqual(group.members.map(m => m.id).sort(), [alex.id, blake.id, casey.id].sort());
  // The evaluation pages decide who to list from this setting
  assert.equal(group.class.include_self_eval, 0);

  const config = ok(await get(`/api/classes/${cls.id}/config`, alex.token), 'class config');
  assert.equal(config.min_comment_words, 0);
  const readOnly = ok(await get(`/api/evaluations/is-read-only?phase=1&class_id=${cls.id}`, alex.token), 'is-read-only');
  assert.equal(readOnly.isReadOnly, false);
});

test('a student submits phase evaluations and reads them back', async () => {
  for (const teammate of [blake, casey]) {
    const saved = ok(await post('/api/evaluations', alex.token, phaseEvaluation(cls.id, 1, teammate.id)), 'submit evaluation');
    assert.ok(saved.id, 'the saved evaluation has an id');
  }
  const mine = ok(await get(`/api/evaluations/my-evaluations?class_id=${cls.id}`, alex.token), 'my evaluations');
  assert.equal(mine.length, 2);
  assert.deepEqual(mine.map(e => e.evaluatee_id).sort(), [blake.id, casey.id].sort());
  assert.ok(mine.every(e => e.phase === 1 && e.score === 90 && e.contribution === 4));
});

test('submitting again updates the evaluation instead of adding one', async () => {
  ok(await post('/api/evaluations', alex.token, phaseEvaluation(cls.id, 1, blake.id, { score: 75, comments: 'Revised comment.' })), 'resubmit');
  const mine = ok(await get(`/api/evaluations/my-evaluations?class_id=${cls.id}`, alex.token), 'my evaluations');
  assert.equal(mine.length, 2);
  const aboutBlake = mine.find(e => e.evaluatee_id === blake.id);
  assert.equal(aboutBlake.score, 75);
  assert.equal(aboutBlake.comments, 'Revised comment.');
});

test('out-of-range phases and scores are rejected', async () => {
  assert.equal((await post('/api/evaluations', alex.token, phaseEvaluation(cls.id, 9, blake.id))).status, 400);
  assert.equal((await post('/api/evaluations', alex.token, phaseEvaluation(cls.id, 1, blake.id, { score: 150 }))).status, 400);
});

test('a student submits the final evaluation', async () => {
  const points = { [blake.id]: 12, [casey.id]: 11 };
  for (const teammate of [blake, casey]) {
    ok(await post('/api/evaluations/final-comments', alex.token, {
      class_id: cls.id, evaluatee_id: teammate.id, comments: 'Consistent all project long.', final_points: points[teammate.id]
    }), 'submit final comment');
  }
  const mine = ok(await get(`/api/evaluations/my-final-comments?class_id=${cls.id}`, alex.token), 'my final comments');
  assert.equal(mine.length, 2);
  assert.equal(mine.reduce((sum, fc) => sum + fc.final_points, 0), 23);
});

test('the instructor dashboard gets this class, and only this class', async () => {
  // A second class with its own evaluation, to prove the filter
  const other = await createPhaseClass(teacher.token);
  const [p, q] = await enrollStudents(teacher.token, other.id, { 'Group 1': 2 });
  ok(await post('/api/evaluations', p.token, phaseEvaluation(other.id, 1, q.id)), 'evaluation in the other class');

  const res = await get(`/api/evaluations/all?class_id=${cls.id}`, teacher.token);
  const all = ok(res, 'evaluations/all');
  assert.equal(all.length, 2);
  assert.ok(all.every(e => e.class_id === cls.id));
  assert.ok(all.every(e => e.evaluator_id === alex.id));
  assert.ok(all[0].evaluator_name && all[0].evaluatee_name, 'rows carry names for display');
  assert.match(res.headers.get('server-timing') || '', /^db;dur=/, 'the response reports its database time');

  const finals = ok(await get(`/api/evaluations/all-final-comments?class_id=${cls.id}`, teacher.token), 'all-final-comments');
  assert.equal(finals.length, 2);
  assert.ok(finals.every(fc => fc.class_id === cls.id));

  const otherAll = ok(await get(`/api/evaluations/all?class_id=${other.id}`, teacher.token), 'evaluations/all other');
  assert.equal(otherAll.length, 1);

  // The administrator sees the same per-class slice
  const { token } = await admin();
  assert.equal(ok(await get(`/api/evaluations/all?class_id=${cls.id}`, token)).length, 2);
});

test('without self-evaluation, a student is done once every teammate is evaluated', async () => {
  // Alex evaluated both teammates in phase 1; nobody else has started
  const waiting = await needsNudge(1);
  assert.ok(!waiting.includes(alex.id), 'Alex is complete without evaluating themself');
  assert.ok(waiting.includes(blake.id) && waiting.includes(devon.id));
});

test('with self-evaluation turned on, the student also owes one for themself', async () => {
  await setSelfEvaluation(true);
  const group = ok(await get(`/api/groups/my/group?class_id=${cls.id}`, alex.token), 'my group');
  assert.equal(group.class.include_self_eval, 1);
  assert.ok((await needsNudge(1)).includes(alex.id), 'Alex now owes a self-evaluation');

  ok(await post('/api/evaluations', alex.token, phaseEvaluation(cls.id, 1, alex.id)), 'self-evaluation');
  assert.ok(!(await needsNudge(1)).includes(alex.id), 'and is complete once it is in');

  await setSelfEvaluation(false);
  assert.ok(!(await needsNudge(1)).includes(alex.id));
});

test('updating a class without mentioning self-evaluation leaves it alone', async () => {
  await setSelfEvaluation(true);
  ok(await put(`/api/classes/${cls.id}`, teacher.token, {
    name: cls.name, semester: 'Test Term', evaluation_mode: 'phases', num_phases: 2, has_final_evaluation: 1, show_groups: 1
  }), 'update class');
  const group = ok(await get(`/api/groups/my/group?class_id=${cls.id}`, alex.token), 'my group');
  assert.equal(group.class.include_self_eval, 1);
  await setSelfEvaluation(false);
});
