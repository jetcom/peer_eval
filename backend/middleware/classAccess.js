const prisma = require('../lib/prisma');

// Who may see or change a class's data.
//
// Being a teacher is not enough to read a class: a teacher manages only the
// classes they own or are listed on as an instructor. An admin manages every
// class. A student may view (not manage) the classes they are enrolled in.

// Prisma filter matching the classes a teacher manages
const managedBy = (userId) => ({
  OR: [
    { teacherId: userId },
    { instructors: { some: { userId } } }
  ]
});

async function canManageClass(user, classId) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'teacher' || !Number.isInteger(classId)) return false;
  const cls = await prisma.class.findFirst({
    where: { id: classId, ...managedBy(user.id) },
    select: { id: true }
  });
  return !!cls;
}

async function canViewClass(user, classId) {
  if (!user || !Number.isInteger(classId)) return false;
  if (await canManageClass(user, classId)) return true;
  const enrollment = await prisma.classEnrollment.findUnique({
    where: { classId_userId: { classId, userId: user.id } },
    select: { id: true }
  });
  return !!enrollment;
}

// Teachers and admins can view a student's pages by passing ?user_id=N.
// Returns the id of the student whose data the request is for, or null when
// the caller may not see that student: a teacher may only stand in for a
// student enrolled in a class they manage (the given class, when there is
// one). Anyone else who passes user_id simply gets their own data.
async function resolveStudentId(req, classId) {
  const asked = req.query.user_id ? parseInt(req.query.user_id) : null;
  if (!asked || asked === req.user.id) return req.user.id;
  if (req.user.role === 'admin') return asked;
  if (req.user.role !== 'teacher') return req.user.id;
  const enrollment = await prisma.classEnrollment.findFirst({
    where: {
      userId: asked,
      ...(Number.isInteger(classId) ? { classId } : {}),
      class: managedBy(req.user.id)
    },
    select: { id: true }
  });
  return enrollment ? asked : null;
}

// Look up the class that a record belongs to (null when there is none)
async function classIdOfAssignment(assignmentId) {
  if (!Number.isInteger(assignmentId)) return null;
  const a = await prisma.assignment.findUnique({ where: { id: assignmentId }, select: { classId: true } });
  return a?.classId ?? null;
}

async function classIdOfEvalType(evalTypeId) {
  if (!Number.isInteger(evalTypeId)) return null;
  const et = await prisma.assignmentEvalType.findUnique({
    where: { id: evalTypeId },
    select: { assignment: { select: { classId: true } } }
  });
  return et?.assignment?.classId ?? null;
}

async function classIdOfGroup(groupId) {
  if (!Number.isInteger(groupId)) return null;
  const g = await prisma.group.findUnique({ where: { id: groupId }, select: { classId: true } });
  return g?.classId ?? null;
}

// Route middleware. `resolve` returns the class id the request is about
// (by default the :id in the URL).
const guard = (check) => (resolve = (req) => parseInt(req.params.id)) => async (req, res, next) => {
  try {
    const classId = await resolve(req);
    if (!Number.isInteger(classId)) {
      return res.status(404).json({ error: 'Not found' });
    }
    if (!await check(req.user, classId)) {
      return res.status(403).json({ error: 'Not authorized for this class' });
    }
    next();
  } catch (err) {
    console.error('Class access check error:', err);
    res.status(500).json({ error: 'Database error' });
  }
};

const requireClassManager = guard(canManageClass);
const requireClassMember = guard(canViewClass);

module.exports = {
  managedBy,
  canManageClass,
  canViewClass,
  resolveStudentId,
  classIdOfAssignment,
  classIdOfEvalType,
  classIdOfGroup,
  requireClassManager,
  requireClassMember
};
