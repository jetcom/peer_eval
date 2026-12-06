// The tutorials, in the order instructors should watch them. Each step is
// { say, do?, speak?, lead? }: `say` is the caption and, unless `speak` gives
// a spelling the voice pronounces better, the narration; `do` drives the
// screen (see makeScreen in record.js) while the line is spoken.
const fs = require('fs');
const path = require('path');

const btn = (text, extra = {}) => ({ text, in: 'button', ...extra });
const tab = (text) => ({ text, in: 'button.tab', startsWith: true });
const modalTab = (text) => ({ text, in: 'button:not(.tab):not(.btn)' });
// Chooses a class in the Current Class menu at the top of the dashboard
const pickClass = async (s, name) => {
  await s.click('.class-selector-btn');
  await s.click({ text: name, in: '.class-selector-item', startsWith: true });
};
const heading = (text) => ({ text, in: 'h1, h2, h3, h4', startsWith: true });
const field = (label, css = 'input') => ({ css, within: label, withinSel: '.form-group' });

// A small roster in the layout a learning management system exports
function rosterCsv() {
  const teams = {
    'Team Atlas': [['Nora', 'Whitfield'], ['Diego', 'Morales'], ['Hana', 'Kimura'], ['Peter', 'Olsen']],
    'Team Beacon': [['Imani', 'Okoye'], ['Marco', 'Rossi'], ['Leila', 'Farouk'], ['Sam', 'Gallagher']],
    'Team Comet': [['Anika', 'Sharma'], ['Jules', 'Moreau'], ['Tariq', 'Aziz'], ['Erin', 'Holloway']],
  };
  const rows = ['OrgDefinedId,Last Name,First Name,Email,Project Team,End-of-Line Indicator'];
  let n = 0;
  for (const [team, members] of Object.entries(teams)) {
    for (const [first, last] of members) rows.push(`#${630000000 + (++n) * 4409},${last},${first},${(first[0] + last).toLowerCase()}@example.edu,${team},#`);
  }
  const file = path.join(process.env.WORK, 'capstone-roster.csv');
  fs.writeFileSync(file, rows.join('\r\n'));
  return file;
}

// Passwords typed on screen in the sign-in video (they show as dots)
const TEMP_PASSWORD = 'Welcome-4821';
const NEW_PASSWORD = 'maple-river-27';

module.exports = [
  {
    id: 'signing-in',
    kicker: 'For students and instructors',
    title: 'Signing in to PeerEval',
    subtitle: 'Your first sign-in, and what to do if you forget your password',
    public: true,
    who: null,
    start: '/login',
    // A student who has just been added (temporary password, must change it)
    // and an instructor with a known password
    setup: async (s) => {
      const { PrismaClient } = require('@prisma/client');
      const bcrypt = require('bcryptjs');
      const prisma = new PrismaClient({ datasources: { db: { url: `file:${process.env.WORK}/demo.db` } } });
      await prisma.user.update({ where: { email: 'mokafor@example.edu' }, data: { password: bcrypt.hashSync(TEMP_PASSWORD, 10), mustChangePassword: 1 } });
      await prisma.user.update({ where: { email: 'priya.raman@example.edu' }, data: { password: bcrypt.hashSync(NEW_PASSWORD, 10), mustChangePassword: 0 } });
      await prisma.$disconnect();
      await s.page.evaluate(() => localStorage.removeItem('token'));
      await s.go('/login');
    },
    steps: [
      { say: 'This video shows how to sign in to PeerEval, first as a student, and then as an instructor.',
        speak: 'This video shows how to sign in to Peer Eval, first as a student, and then as an instructor.' },
      { say: 'Students do not create an account. When your instructor adds you to a class, PeerEval emails you a sign-in link and a temporary password.',
        speak: 'Students do not create an account. When your instructor adds you to a class, Peer Eval emails you a sign-in link and a temporary password.',
        do: async (s) => { await s.point(field('Email')); } },
      { say: 'Enter your email address and the temporary password from that email, then click Login.',
        do: async (s) => {
          await s.type(field('Email'), 'mokafor@example.edu');
          await s.type(field('Password'), TEMP_PASSWORD);
          await s.click(btn('Login'));
        } },
      { say: 'The first time you sign in, you are asked to choose a password of your own.',
        do: async (s) => {
          await s.type(field('Current Password'), TEMP_PASSWORD);
          await s.type(field('New Password'), NEW_PASSWORD);
          await s.type(field('Confirm New Password'), NEW_PASSWORD);
          await s.click(btn('Change Password'));
        } },
      { say: 'That brings you to your dashboard, where your class and its evaluations are listed.',
        do: async (s) => { await s.wait(2500); await s.scrollBy(240); } },
      { say: 'If you forget your password later, click Forgot your password on the sign-in page, and a reset link is emailed to you.',
        do: async (s) => { await s.click(btn('Logout')); await s.point({ text: 'Forgot your password?', in: 'a' }); } },
      { say: 'Instructors do create an account, and it is approved before first use. On the sign-in page, click Instructor, Register for access.',
        do: async (s) => { await s.wait(3500); await s.click({ text: 'Instructor? Register for access', in: 'a' }); } },
      { say: 'Enter your name, your school email address, your university and department, and choose a password.',
        do: async (s) => {
          await s.type(field('First Name'), 'Jordan');
          await s.type(field('Last Name'), 'Ellis');
          await s.type(field('Email'), 'jordan.ellis@example.edu');
          await s.type(field('University'), 'Example University');
          await s.type(field('Department'), 'Mathematics');
        } },
      { say: 'After you submit the request, an administrator reviews it, and you get an email as soon as your account is approved.',
        do: async (s) => { await s.point({ css: 'button[type=submit]' }); } },
      { say: 'From then on, sign in on the same page with your email and password. Instructors arrive at the Teacher Dashboard.',
        do: async (s) => {
          await s.go('/login');
          await s.type(field('Email'), 'priya.raman@example.edu');
          await s.type(field('Password'), NEW_PASSWORD);
          await s.click(btn('Login'));
        } },
      { say: 'The Tutorials button at the top opens short videos on setting up a class, tracking progress and reading the results.',
        do: async (s) => { await s.point(btn('Tutorials')); } },
    ],
  },
  {
    id: 'getting-started',
    title: 'Create a class and add your students',
    subtitle: 'From an empty dashboard to a class with a roster and teams',
    // Re-recording must start without the class this video creates
    setup: async (s) => {
      await s.page.evaluate(async () => {
        const headers = { Authorization: 'Bearer ' + localStorage.getItem('token') };
        const classes = await (await fetch('/api/classes', { headers })).json();
        for (const c of classes.filter(c => c.name === 'Capstone Project')) await fetch('/api/classes/' + c.id, { method: 'DELETE', headers });
      });
      await s.go('/teacher');
    },
    steps: [
      { say: 'Welcome to PeerEval. In this video you will create your first class and add your students and their teams.',
        speak: 'Welcome to Peer Eval. In this video you will create your first class, and add your students and their teams.' },
      { say: 'This is the Teacher Dashboard. Click New Class, then give the class a name and, if you like, a section and a semester.',
        do: async (s) => {
          await s.click(btn('+ New Class'));
          await s.type(field('Class Name'), 'Capstone Project');
          await s.type(field('Section'), '01');
          await s.type(field('Semester'), 'Spring 2027');
        } },
      { say: 'Click Create Class. The new class becomes the current class, and the tabs below now belong to it.',
        do: async (s) => { await s.click(btn('Create Class')); await s.scrollTo(heading('Managing:'), 120); } },
      { say: 'Next, add your students. Open the Students tab, and click Upload CSV.',
        speak: 'Next, add your students. Open the Students tab, and click Upload C S V.',
        do: async (s) => { await s.click(tab('Students')); await s.scrollTo(heading('Managing:'), 20); await s.click(btn('Upload CSV')); } },
      { say: 'The quickest way is a CSV file with one row per student: ID, last name, first name, email and a group name. A class list exported from your learning management system usually works as it is.',
        speak: 'The quickest way is a C S V file with one row per student: I D, last name, first name, email, and a group name. A class list exported from your learning management system usually works as it is.',
        do: async (s) => { await s.point(heading('Upload Students')); } },
      { say: 'Leave this box checked to email every student their sign-in details as soon as they are added. Here we will turn it off and send the invitations later.',
        do: async (s) => { await s.wait(3500); await s.click({ css: 'input[type=checkbox]', within: 'Send notification emails', withinSel: 'label' }); } },
      { say: 'Choose your file. Before anything is saved, PeerEval shows you what it found: the students, and the teams it read from the group column.',
        speak: 'Choose your file. Before anything is saved, Peer Eval shows you what it found: the students, and the teams it read from the group column.',
        do: async (s) => { await s.upload({ text: 'Click to upload CSV file', in: 'label, div, span, p', startsWith: true }, rosterCsv()); } },
      { say: 'If it looks right, confirm the import.',
        do: async (s) => { await s.click(btn('Confirm Import')); } },
      { say: 'The roster is in. Students who were not emailed can be invited at any time with Send All Invites.',
        do: async (s) => { await s.point(btn('Send All Invites')); } },
      { say: 'The Groups tab shows the teams. In a peer evaluation, each student rates the other members of their own group.',
        do: async (s) => { await s.click(tab('Groups')); } },
      { say: 'Your class is ready. The next video shows how to choose what students evaluate, and when it is due.',
        do: async (s) => { await s.wait(1500); await s.point(btn('Class Settings')); } },
    ],
  },
  {
    id: 'class-settings',
    title: 'Choose what students evaluate, and when',
    subtitle: 'Evaluation mode, due dates, rubric, options and reminders',
    steps: [
      { say: 'This video covers class settings: how students evaluate each other, when evaluations are due, and which rubric they use.' },
      { say: 'Pick a class from the Current Class menu, then click Class Settings.',
        do: async (s) => { await pickClass(s, 'Software Engineering'); await s.click(btn('Class Settings')); } },
      { say: 'Basic Info holds the class name, the time zone used for due dates, and the evaluation mode.',
        do: async (s) => { await s.point({ option: 'Phase-Based' }); } },
      { say: 'There are two modes. Phase-based suits a long team project: students rate their teammates once per phase, with an optional final evaluation. Assignment-based ties evaluations to specific assignments, such as presentations or papers.' },
      { say: 'In a phase-based class, the Schedule tab sets the number of phases and a due date for each one.',
        do: async (s) => { await s.click(modalTab('Schedule')); } },
      { say: 'Criteria is where you pick the rubric. The default template rates contribution, communication, reliability, quality of work and collaboration from one to five, with a written comment.',
        do: async (s) => { await s.click(modalTab('Criteria')); await s.point({ option: '-- Default Template --' }); } },
      { say: 'Under Options you can require a minimum number of words in comments, accept late submissions for a set window, and ask students to evaluate themselves as well.',
        do: async (s) => {
          await s.click(modalTab('Options'));
          await s.point(field('Minimum Comment Words'));
          await s.wait(1800);
          await s.point({ text: 'Allow late submissions', in: 'label, span', startsWith: true });
          await s.wait(1500);
          await s.point({ text: 'Include self-evaluation', in: 'label, span', startsWith: true });
        } },
      { say: 'Reminders are automatic. By default, students who have not finished get an email twenty-four hours before the deadline, and you get a summary of who was reminded.',
        do: async (s) => { await s.click(modalTab('Reminders')); await s.point({ text: '24 hours before', in: 'div, span, strong', startsWith: true }); } },
      { say: 'Save Changes applies your settings.',
        do: async (s) => { await s.click(btn('Save Changes')); } },
      { say: 'An assignment-based class has an Assignments tab in place of Schedule.',
        do: async (s) => { await pickClass(s, 'Technical Communication'); await s.click(btn('Class Settings')); await s.click(modalTab('Assignments')); } },
      { say: 'Add an assignment, give it a due date, and choose how it is evaluated: peer evaluation among teammates, audience evaluation of the groups presenting, or paper review.',
        do: async (s) => {
          await s.point(field('Assignment Name'));
          await s.wait(2200);
          await s.point({ text: 'Peer Evaluation', in: 'label *', startsWith: true });
          await s.wait(1600);
          await s.point({ text: 'Audience Evaluation', in: 'label *', startsWith: true });
          await s.wait(1600);
          await s.point({ text: 'Paper Review', in: 'label *', startsWith: true });
        } },
      { say: 'Existing assignments are listed below, each with its own rubric and due date.',
        do: async (s) => { await s.point({ text: '1. Lightning Talks', in: 'h4, h5, strong, span, div', startsWith: true }); await s.wait(1200); await s.click(btn('Cancel')); } },
      { say: 'To write your own rubric, open Templates at the top of the dashboard, duplicate a system template, and edit its criteria.',
        do: async (s) => { await s.click(tab('Templates')); await s.point(btn('Duplicate', { nth: 1 })); } },
    ],
  },
  {
    id: 'progress',
    title: 'Track progress and send reminders',
    subtitle: 'Who has finished, who has not, and how to nudge them',
    setup: async (s) => {
      // A live site has reminder message templates; give the demo one too
      await s.page.evaluate(async () => {
        const headers = { Authorization: 'Bearer ' + localStorage.getItem('token'), 'Content-Type': 'application/json' };
        const existing = await (await fetch('/api/nudge-templates', { headers })).json();
        if (existing.length === 0) {
          await fetch('/api/nudge-templates', { method: 'POST', headers, body: JSON.stringify({
            name: 'Friendly reminder', subject: 'Reminder: peer evaluations are due soon', is_default: true,
            message: 'Just a reminder that your peer evaluations are still open. They only take a few minutes, and your teammates are counting on your feedback.',
          }) });
        }
      });
      await s.go('/teacher');
      await pickClass(s, 'Software Engineering');
      await s.page.evaluate(() => window.scrollTo(0, 0));
    },
    steps: [
      { say: 'Once evaluations are open, the Progress tab shows who has finished and who has not.' },
      { say: 'Overall Completion is the share of all expected submissions that are in. Progress by Phase breaks that down into done, partly done and not started.',
        do: async (s) => { await s.scrollTo(heading('Overall Completion'), 40); await s.point(heading('Progress by Phase')); } },
      { say: 'The heat map shows every pair. Each row is an evaluator, and each column is a teammate they rate. Green means submitted, and red means missing.',
        do: async (s) => { await s.scrollTo(heading('Evaluation Heat Map'), 40); await s.wait(2500); await s.select({ option: 'Phase 3', within: 'Evaluation Heat Map', withinSel: '.card' }, 'Phase 3'); } },
      { say: 'Further down, Who Needs a Nudge lists the students with unfinished evaluations, phase by phase.',
        do: async (s) => { await s.scrollTo(heading('Who Needs a Nudge'), 40); } },
      { say: 'Tick the students you want to remind, or use Select All for a phase.',
        do: async (s) => { await s.click({ text: 'Abernathy, Noah', in: 'div, span', startsWith: true, leaf: true }); await s.click(btn('Select All', { nth: 1 })); } },
      { say: 'Then choose a message template, or write your own, and send. Each student gets an email with a link straight to their evaluations.',
        do: async (s) => { await s.scrollTo(heading('Send Reminder Email'), 200); await s.select({ option: 'Custom message' }, 'Friendly reminder'); await s.wait(1200); await s.point({ text: 'Send Reminder to', in: 'button', startsWith: true }); } },
      { say: 'The Evaluators tab gives the same picture per student: how many evaluations each has completed, whether they wrote comments, and the average score they gave.',
        do: async (s) => { await s.scrollTo(heading('Managing:'), 20); await s.click(tab('Evaluators')); await s.scrollTo(heading('Evaluators'), 30); } },
      { say: 'If someone needs more time, Extensions sets a later due date for individual students.',
        do: async (s) => { await s.point(btn('Extensions')); } },
    ],
  },
  {
    id: 'reports',
    title: 'Read the results',
    subtitle: 'Scores, comments and exports on the Reports tab',
    setup: async (s) => { await pickClass(s, 'Software Engineering'); await s.page.evaluate(() => window.scrollTo(0, 0)); },
    steps: [
      { say: 'When evaluations are in, the Reports tab shows how each student was rated by their teammates.' },
      { say: 'Open Reports for the class.',
        do: async (s) => { await s.scrollTo(heading('Managing:'), 20); await s.click(tab('Reports')); } },
      { say: 'Each row is a student. The columns are the rubric criteria, averaged across everyone who rated them, with an overall score out of one hundred.',
        do: async (s) => { await s.scrollTo(heading('Evaluation Reports'), 30); await s.point({ text: 'Contribution', in: 'th' }); } },
      { say: 'The colors make outliers easy to spot. Here, one student is rated well below the rest of the team.',
        do: async (s) => { await s.point({ text: 'Abernathy, Noah', in: 'td, td *', startsWith: true }); } },
      { say: 'Click a student to read the individual ratings and the written comments behind the averages.',
        do: async (s) => { await s.click({ text: 'Abernathy, Noah', in: 'td, td *', startsWith: true }); await s.scrollBy(260); } },
      { say: 'Use the Phase menu to move between phases and see how ratings change over the project.',
        do: async (s) => { await s.scrollTo(heading('Evaluation Reports'), 30); await s.select({ option: 'Phase 1 (Peer)' }, 'Phase 3'); } },
      { say: 'Export Averages downloads the summary table, and Export All Responses downloads every score and comment, ready for your gradebook.',
        do: async (s) => { await s.point(btn('Export Averages')); await s.wait(2200); await s.point(btn('Export All Responses')); } },
    ],
  },
  {
    id: 'student-view',
    title: 'What your students see',
    subtitle: 'The student dashboard and an evaluation form',
    who: 'student',
    start: '/dashboard',
    // The seeded due dates are fixed and eventually all in the past, which
    // makes the form read-only; keep phase 4 open whenever this is recorded.
    setup: async (s) => {
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient({ datasources: { db: { url: `file:${process.env.WORK}/demo.db` } } });
      await prisma.phaseDueDate.updateMany({ where: { classId: s.tokens.classId, phase: 4 }, data: { dueDate: new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10) + 'T23:59' } });
      await prisma.$disconnect();
      await s.go('/dashboard');
    },
    steps: [
      { say: 'It helps to know what your students see. This video follows one student through an evaluation.' },
      { say: 'Students sign in with the details from their invitation email. Their dashboard lists each evaluation with its due date and whether it is done.',
        do: async (s) => { await s.wait(2500); await s.scrollBy(260); } },
      { say: 'An evaluation form lists each teammate. For every criterion, the student picks a rating from one to five.',
        do: async (s) => {
          await s.go(`/evaluate/4?class_id=${s.tokens.classId}`);
          await s.scrollTo({ text: 'Ferreira, Lucas', in: '.card *', startsWith: true, leaf: true }, 30);
          for (const i of [3, 8, 12, 18, 23]) await s.click({ css: 'input[type=radio]', within: 'Ferreira, Lucas', withinSel: '.card', nth: i });
        } },
      { say: 'They give an overall score out of one hundred, and write a comment explaining it. If you set a minimum word count, the form enforces it.',
        do: async (s) => {
          await s.type({ css: 'input[type=number]', within: 'Ferreira, Lucas', withinSel: '.card' }, '78');
          await s.type({ css: 'textarea', within: 'Ferreira, Lucas', withinSel: '.card' }, 'Good work on the API layer this phase. Could speak up a bit more in meetings.');
        } },
      { say: 'Comments are kept as a draft while they type, so they can stop and come back. Nothing is submitted until they click Save All Evaluations.',
        do: async (s) => { await s.wait(2500); await s.point(btn('Save All Evaluations')); } },
      { say: 'To check this for one of your own students, click View as Student on your dashboard and choose their name.' },
    ],
  },
];
