// An assignment-based class: peer evaluations within a group and audience
// evaluations of the other groups.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { get, post, put, ok, createTeacher, createAssignmentClass, enrollStudents, FUTURE } = require('./helpers');

let teacher, cls, alex, blake, casey, devon, assignment, peer, audience;

const scoresFor = (evalType, value = 4) => evalType.criteria.map(c => (
  (c.question_type || 'likert') === 'open_response'
    ? { criterion_id: c.id, score: null, text_response: 'A written answer.' }
    : { criterion_id: c.id, score: value, text_response: null }
));

before(async () => {
  teacher = await createTeacher();
  cls = await createAssignmentClass(teacher.token);
  [alex, blake, casey, devon] = await enrollStudents(teacher.token, cls.id, { 'Group 1': 3, 'Group 2': 2 });

  const list = ok(await get(`/api/assignments/class/${cls.id}`, teacher.token), 'class assignments');
  assert.equal(list.length, 1);
  assignment = list[0];
  peer = assignment.eval_types.find(et => et.eval_type === 'peer');
  audience = assignment.eval_types.find(et => et.eval_type === 'audience');
});

test('the class is created with its assignment, evaluation types and criteria', () => {
  assert.equal(assignment.name, 'Presentation 1');
  assert.equal(peer.target_type, 'individual');
  assert.equal(audience.target_type, 'group');
  assert.ok(peer.criteria.length > 0, 'peer criteria come from the default template');
  assert.ok(audience.criteria.length > 0, 'audience criteria come from the default template');
  assert.equal(peer.include_self, false);
});

test('a student loads everything the evaluation page asks for', async () => {
  const detail = ok(await get(`/api/assignments/${assignment.id}`, alex.token), 'assignment');
  assert.equal(detail.eval_types.length, 2);
  const mine = ok(await get(`/api/assignments/evaluations/my/${cls.id}`, alex.token), 'my assignment evaluations');
  assert.equal(mine.assignments.length, 1);
  assert.deepEqual(mine.assignments[0].evaluations.individual, []);
  ok(await get(`/api/groups/my/group?class_id=${cls.id}`, alex.token), 'my group');
  ok(await get('/api/evaluations/attachments/status', alex.token), 'attachment status');
  ok(await get(`/api/evaluations/drafts?scope=assign:${peer.id}`, alex.token), 'drafts');
});

test('a student submits peer evaluations and reads them back', async () => {
  for (const teammate of [blake, casey]) {
    const saved = ok(await post('/api/assignments/evaluations/individual', alex.token, {
      evaluatee_id: teammate.id, eval_type_id: peer.id, comments: 'Pulled their weight.', scores: scoresFor(peer)
    }), 'submit peer evaluation');
    assert.ok(saved.id);
  }
  const mine = ok(await get(`/api/assignments/evaluations/my/${cls.id}`, alex.token), 'my assignment evaluations');
  const individual = mine.assignments[0].evaluations.individual;
  assert.equal(individual.length, 2);
  assert.deepEqual(individual.map(e => e.evaluatee_id).sort(), [blake.id, casey.id].sort());
  assert.equal(individual[0].scores.length, peer.criteria.length);
});

test('a student submits an audience evaluation of the other group', async () => {
  const info = ok(await get(`/api/assignments/eval-type/${audience.id}/audience`, alex.token), 'audience targets');
  assert.equal(info.targets.length, 1, 'the only target is the other group');
  const target = info.targets[0];
  assert.equal(target.kind, 'group');

  ok(await post('/api/assignments/evaluations/group', alex.token, {
    group_id: target.id, eval_type_id: audience.id, comments: 'Clear and well paced.', scores: scoresFor(audience, 5)
  }), 'submit audience evaluation');

  const mine = ok(await get(`/api/assignments/evaluations/my/${cls.id}`, alex.token), 'my assignment evaluations');
  assert.equal(mine.assignments[0].evaluations.group.length, 1);
  assert.equal(mine.assignments[0].evaluations.group[0].group_id, target.id);
});

test('the instructor report holds exactly what was submitted', async () => {
  const report = ok(await get(`/api/assignments/evaluations/admin/${cls.id}`, teacher.token), 'admin evaluations');
  assert.equal(report.assignments.length, 1);
  assert.equal(report.individual_evaluations.length, 2);
  assert.equal(report.group_evaluations.length, 1);
  assert.ok(report.individual_evaluations.every(e => e.evaluator_id === alex.id));
  assert.ok(report.individual_evaluations[0].evaluatee_name);
  assert.ok(report.group_evaluations[0].group_name);
});

test('students who have submitted nothing are the ones to nudge', async () => {
  const res = ok(await get(`/api/notifications/needs-nudge/${cls.id}?assignmentId=${assignment.id}`, teacher.token), 'needs-nudge');
  const waiting = res.students.map(s => s.id);
  assert.ok(!waiting.includes(alex.id));
  assert.ok(waiting.includes(blake.id) && waiting.includes(devon.id));
});

test('the class self-evaluation setting carries onto its peer evaluations', async () => {
  const withSelf = await createAssignmentClass(teacher.token, { include_self_eval: 1 });
  const peerOf = async (classId) => ok(await get(`/api/assignments/class/${classId}`, teacher.token))
    .flatMap(a => a.eval_types).filter(et => et.eval_type === 'peer');
  const audienceOf = async (classId) => ok(await get(`/api/assignments/class/${classId}`, teacher.token))
    .flatMap(a => a.eval_types).filter(et => et.eval_type === 'audience');

  assert.deepEqual((await peerOf(withSelf.id)).map(et => et.include_self), [true]);
  assert.deepEqual((await audienceOf(withSelf.id)).map(et => et.include_self), [false]);

  // An assignment added later follows the class
  const added = await post('/api/assignments', teacher.token, {
    class_id: withSelf.id, name: 'Presentation 2', due_date: FUTURE,
    eval_types: [{ eval_type: 'peer', name: 'Peer Evaluation', target_type: 'individual' }]
  });
  assert.equal(added.status, 201, 'add assignment');
  assert.deepEqual((await peerOf(withSelf.id)).map(et => et.include_self), [true, true]);

  // Turning the setting off in class settings reaches every peer evaluation
  ok(await put(`/api/classes/${withSelf.id}`, teacher.token, {
    name: withSelf.name, semester: 'Test Term', evaluation_mode: 'assignments', num_phases: 0,
    has_final_evaluation: 0, show_groups: 1, include_self_eval: 0
  }), 'update class');
  assert.deepEqual((await peerOf(withSelf.id)).map(et => et.include_self), [false, false]);
});
