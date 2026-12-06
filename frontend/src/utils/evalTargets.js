// Who a student evaluates within their own group.
//
// A class's "Include self-evaluation" setting decides whether the student
// is one of their own targets. Phase-based classes read it from the class;
// assignment-based classes copy it onto each peer evaluation type.

export const includesSelf = (classData) =>
  classData?.include_self_eval === 1 || classData?.include_self_eval === true;

// The group members `evaluatorId` has to evaluate
export const evalTargets = (members, evaluatorId, includeSelf) => {
  const list = members || [];
  return includeSelf ? list : list.filter(m => m.id !== evaluatorId);
};

// How many of `rows` (evaluations or final comments) are about a target
export const countForTargets = (rows, targets) => {
  const ids = new Set(targets.map(m => m.id));
  return new Set(rows.filter(r => ids.has(r.evaluatee_id)).map(r => r.evaluatee_id)).size;
};

// Instructor views: ids of the students in `group` that `studentId` evaluates
export const targetIdsIn = (group, studentId, includeSelf) => new Set(
  evalTargets((group?.members || []).filter(m => m.role === 'student'), studentId, includeSelf)
    .map(m => m.id)
);

// How many of `targetIds` the student has a row for among `rows`
export const submittedFor = (rows, studentId, targetIds) => new Set(
  rows.filter(r => r.evaluator_id === studentId && targetIds.has(r.evaluatee_id))
    .map(r => r.evaluatee_id)
).size;
