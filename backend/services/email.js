const { Resend } = require('resend');

// Initialize Resend with API key. Without one the server still starts
// (beta, tests, local development); every send below checks for the key
// first and reports that email is not configured.
const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

// Default from address - use your verified domain
const DEFAULT_FROM = process.env.RESEND_FROM_EMAIL || process.env.EMAIL_FROM || 'PeerEvals <hello@peerevals.app>';
const APP_URL = process.env.FRONTEND_URL || 'http://localhost:3002';

/**
 * Send an email using Resend
 * @param {Object} options - Email options
 * @param {string|string[]} options.to - Recipient email(s)
 * @param {string} options.subject - Email subject
 * @param {string} options.html - HTML content
 * @param {string} [options.text] - Plain text content (optional)
 * @param {string} [options.from] - From address (optional)
 * @param {string} [options.replyTo] - Reply-To address (optional)
 * @returns {Promise<Object>} - Resend response
 */
async function sendEmail({ to, subject, html, text, from = DEFAULT_FROM, replyTo }) {
  if (!process.env.RESEND_API_KEY) {
    console.warn('RESEND_API_KEY not set - email not sent:', { to, subject });
    return { success: false, error: 'RESEND_API_KEY not configured' };
  }

  try {
    const { data, error } = await resend.emails.send({
      from,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text: text || stripHtml(html),
      ...(replyTo ? { replyTo } : {}),
    });

    if (error) {
      console.error('Resend error:', error);
      return { success: false, error };
    }

    console.log('Email sent successfully:', { id: data?.id, to, subject });
    return { success: true, data };
  } catch (err) {
    console.error('Failed to send email:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Delay helper for rate limiting between batch requests
 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Strip HTML tags for plain text version
 */
function stripHtml(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

// ============================================
// EMAIL TEMPLATES
// ============================================

/**
 * Notify admins when a new instructor registers
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const VET_COLORS = { high: '#16a34a', medium: '#d97706', low: '#dc2626' };
const VET_LABELS = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };
const VET_ICONS = { pass: '&#10003;', warn: '!', fail: '&#10007;' };

/**
 * Compact vetting summary block for admin emails. `vet` is the result of
 * instructorVetting.vetInstructor(); omitted when vetting was skipped.
 */
function renderVetBlock(vet, vetUrl) {
  if (!vet) return '';
  const color = VET_COLORS[vet.level] || '#6b7280';
  const rows = vet.signals.map(s => `
        <li style="margin: 3px 0;"><span style="display:inline-block;width:16px;color:${VET_COLORS[s.status === 'pass' ? 'high' : s.status === 'warn' ? 'medium' : 'low']};font-weight:700;">${VET_ICONS[s.status]}</span> ${escapeHtml(s.label)}</li>`).join('');
  return `
      <div style="border-left: 4px solid ${color}; padding: 10px 16px; margin: 16px 0; background: #fafafa; border-radius: 0 8px 8px 0;">
        <p style="margin: 0 0 6px;"><strong style="color: ${color};">${VET_LABELS[vet.level]}</strong> <span style="color:#6b7280;">(${vet.score}/100) that this is a real instructor at the named school</span></p>
        <ul style="margin: 0; padding-left: 4px; list-style: none; font-size: 14px; color: #374151;">${rows}</ul>
        ${vetUrl ? `<p style="margin: 8px 0 0; font-size: 14px;"><a href="${vetUrl}" style="color:#2563eb;">Full vetting report</a></p>` : ''}
      </div>`;
}

async function notifyAdminNewInstructor({ adminEmails, instructor, approveUrl, rejectUrl, vetUrl, vet }) {
  const { firstName, lastName, email, university, department } = instructor;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">New Instructor Registration</h2>
      <p>A new instructor has registered and is awaiting approval:</p>

      <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0;">
        <p style="margin: 5px 0;"><strong>Name:</strong> ${escapeHtml(firstName)} ${escapeHtml(lastName)}</p>
        <p style="margin: 5px 0;"><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p style="margin: 5px 0;"><strong>University:</strong> ${escapeHtml(university || 'Not specified')}</p>
        <p style="margin: 5px 0;"><strong>Department:</strong> ${escapeHtml(department || 'Not specified')}</p>
      </div>
      ${renderVetBlock(vet, vetUrl)}

      ${approveUrl ? `
      <p>
        <a href="${approveUrl}"
           style="display: inline-block; background: #16a34a; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin-right: 12px;">
          Approve
        </a>
        <a href="${rejectUrl}"
           style="display: inline-block; background: #dc2626; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Reject
        </a>
      </p>
      ` : ''}

      <p style="margin-top: 20px;">
        <a href="${APP_URL}/admin?tab=instructors"
           style="color: #2563eb; text-decoration: underline;">
          Or review on the website
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — PeerEvals System
      </p>
    </div>
  `;

  return sendEmail({
    to: adminEmails,
    subject: `New Instructor Registration: ${firstName} ${lastName}`,
    html,
  });
}

/**
 * Tell admins an instructor sent feedback about PeerEval. Replying to the
 * email goes to the instructor.
 */
async function notifyAdminInstructorFeedback({ adminEmails, instructor, worksWell, needsWork }) {
  const name = `${instructor.firstName || ''} ${instructor.lastName || ''}`.trim() || instructor.email;
  const where = [instructor.department, instructor.university].filter(Boolean).join(' - ');

  const section = (title, body, color) => body ? `
      <h3 style="color: #1a1a1a; margin: 24px 0 8px; font-size: 16px;">${title}</h3>
      <div style="border-left: 4px solid ${color}; background: #fafafa; padding: 12px 16px; border-radius: 0 8px 8px 0; white-space: pre-wrap;">${escapeHtml(body)}</div>` : '';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Instructor Feedback</h2>
      <p style="margin: 5px 0;"><strong>${escapeHtml(name)}</strong> (${escapeHtml(instructor.email)})</p>
      ${where ? `<p style="margin: 5px 0; color: #666;">${escapeHtml(where)}</p>` : ''}
      ${section('What works', worksWell, '#16a34a')}
      ${section("What doesn't", needsWork, '#d97706')}

      <p style="margin-top: 24px;">
        <a href="${APP_URL}/admin?tab=feedback" style="color: #2563eb; text-decoration: underline;">
          See all feedback on the website
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        Reply to this email to answer ${escapeHtml(instructor.firstName || name)} directly.<br />
        — PeerEvals System
      </p>
    </div>
  `;

  return sendEmail({
    to: adminEmails,
    subject: `Instructor Feedback from ${name}`,
    html,
    replyTo: instructor.email,
  });
}

/**
 * Follow-up to admins about instructor requests that have sat unanswered.
 * `requests` = [{ instructor, waitingDays, approveUrl, rejectUrl, vetUrl, vet }]
 */
async function sendPendingInstructorDigest({ adminEmails, requests }) {
  if (!requests.length) return { success: true, skipped: true };

  const items = requests.map(r => {
    const i = r.instructor;
    return `
      <div style="border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px 20px; margin: 16px 0;">
        <p style="margin: 0 0 4px; font-size: 16px;"><strong>${escapeHtml(i.firstName)} ${escapeHtml(i.lastName)}</strong>
          <span style="color: #6b7280; font-size: 14px;">&nbsp;waiting ${r.waitingDays} day${r.waitingDays === 1 ? '' : 's'}</span></p>
        <p style="margin: 0; color: #374151; font-size: 14px;">${escapeHtml(i.email)}<br>
          ${escapeHtml([i.department, i.university].filter(Boolean).join(' — ') || 'No school details given')}</p>
        ${renderVetBlock(r.vet, r.vetUrl)}
        <p style="margin: 12px 0 0;">
          <a href="${r.approveUrl}" style="display:inline-block;background:#16a34a;color:#fff;padding:8px 16px;text-decoration:none;border-radius:6px;margin-right:8px;font-size:14px;">Approve</a>
          <a href="${r.rejectUrl}" style="display:inline-block;background:#dc2626;color:#fff;padding:8px 16px;text-decoration:none;border-radius:6px;font-size:14px;">Reject</a>
        </p>
      </div>`;
  }).join('');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Instructor request${requests.length === 1 ? '' : 's'} still waiting</h2>
      <p>${requests.length === 1 ? 'An instructor request has' : `${requests.length} instructor requests have`} been pending for several days without a decision. Each one is still blocked from using PeerEvals.</p>
      ${items}
      <p style="margin-top: 20px;">
        <a href="${APP_URL}/admin?tab=instructors" style="color: #2563eb; text-decoration: underline;">Review all pending requests on the website</a>
      </p>
      <p style="color: #666; font-size: 14px; margin-top: 30px;">— PeerEvals System</p>
    </div>`;

  return sendEmail({
    to: adminEmails,
    subject: requests.length === 1
      ? `Reminder: instructor request from ${requests[0].instructor.firstName} ${requests[0].instructor.lastName} is still waiting`
      : `Reminder: ${requests.length} instructor requests are still waiting`,
    html
  });
}

/**
 * Notify instructor when their account is approved
 */
async function notifyInstructorApproved({ instructor }) {
  const { firstName, email } = instructor;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Your Account Has Been Approved!</h2>
      <p>Hi ${firstName},</p>
      <p>Great news! Your instructor account on PeerEvals has been approved. You can now log in and start creating classes for peer evaluations.</p>

      <p>
        <a href="${APP_URL}/login"
           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Log In Now
        </a>
      </p>

      <p>
        New to PeerEvals? A few short videos walk you through creating a class, adding students,
        setting due dates, tracking progress and reading the results:
        <a href="${APP_URL}/teacher?tutorials=1" style="color: #2563eb;">watch the video tutorials</a>.
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — The PeerEvals Team
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: 'Your PeerEvals Instructor Account Has Been Approved',
    html,
  });
}

/**
 * Notify instructor when their account is rejected
 */
function renderStudentMatches(studentMatches, rejectedEmail) {
  if (!studentMatches || !studentMatches.length) return '';
  const accounts = studentMatches.map(m => {
    const classes = m.classes.filter(k => !k.archived);
    const classList = classes.length
      ? `<ul style="margin: 8px 0 0; padding-left: 20px;">${classes.map(k => `<li style="margin: 3px 0;">${escapeHtml(k.name)}${k.section ? ` (${escapeHtml(k.section)})` : ''}${k.semester ? `, ${escapeHtml(k.semester)}` : ''} &mdash; ${escapeHtml(k.instructor.name)}${k.instructor.email ? ` &lt;${escapeHtml(k.instructor.email)}&gt;` : ''}</li>`).join('')}</ul>`
      : '<p style="margin: 8px 0 0; color: #6b7280;">This account is not enrolled in any active class yet. Your instructor can add you.</p>';
    return `
      <div style="background: #f0fdf4; padding: 16px 20px; border-radius: 8px; margin: 16px 0; border-left: 4px solid #16a34a;">
        <p style="margin: 0 0 4px;">Sign in with: <strong style="font-size: 17px;">${escapeHtml(m.email)}</strong></p>
        ${rejectedEmail && rejectedEmail.toLowerCase() !== m.email.toLowerCase() ? `<p style="margin: 0; color: #6b7280; font-size: 14px;">(not ${escapeHtml(rejectedEmail)}, which you used to register)</p>` : ''}
        <p style="margin: 10px 0 0; font-weight: 600;">Your classes:</p>
        ${classList}
      </div>`;
  }).join('');
  return `
      <p>We found your student account${studentMatches.length > 1 ? 's' : ''}:</p>
      ${accounts}`;
}

async function notifyInstructorRejected({ instructor, reason, studentMatches }) {
  const { firstName, email } = instructor;
  const isStudentMistake = reason && reason.toLowerCase().includes('student');
  const hasMatches = isStudentMistake && studentMatches && studentMatches.length > 0;

  const html = isStudentMistake ? `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Welcome to PeerEvals, ${firstName}!</h2>
      <p>It looks like you registered for an instructor account, but you're actually a student. No worries — your instructor has already created an account for you!</p>
      ${renderStudentMatches(studentMatches, email)}

      <div style="background: #eff6ff; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #2563eb;">
        <p style="margin: 0 0 10px; font-weight: 600;">How to sign in:</p>
        <ol style="margin: 0; padding-left: 20px;">
          <li>Go to the <a href="${APP_URL}/login" style="color: #2563eb;">PeerEvals login page</a></li>
          <li>${hasMatches ? 'Sign in with the address shown above, exactly as written' : 'Sign in with the email address your instructor has on file for you'}</li>
          <li>If you don't know your password, use the <a href="${APP_URL}/forgot-password" style="color: #2563eb;">Forgot Password</a> link with that same address</li>
        </ol>
      </div>

      <p style="color: #6b7280; font-size: 14px;">Tip: many schools have more than one email domain (for example <code>g.rit.edu</code> and <code>rit.edu</code>). PeerEvals only knows the one your instructor entered, so use that exact address even if you normally use the other.</p>

      <p>If you're still having trouble signing in, please contact your instructor for help — they can verify your account and reset your password if needed.</p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — The PeerEvals Team
      </p>
    </div>
  ` : `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Instructor Account Request Update</h2>
      <p>Hi ${firstName},</p>
      <p>Unfortunately, your instructor account request for PeerEvals was not approved at this time.</p>

      ${reason ? `
        <div style="background: #fef2f2; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ef4444;">
          <p style="margin: 0;"><strong>Reason:</strong> ${reason}</p>
        </div>
      ` : ''}

      <p>If you believe this was in error or have questions, please contact your administrator.</p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — The PeerEvals Team
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: isStudentMistake
      ? 'PeerEvals — How to Sign In to Your Student Account'
      : 'PeerEvals Instructor Account Request Update',
    html,
  });
}

/**
 * Send evaluation reminder to student
 */
async function sendEvaluationReminder({ student, className, dueDate, assignmentName, evaluationsRemaining }) {
  const { firstName, email } = student;
  const formattedDate = new Date(dueDate).toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Evaluation Reminder</h2>
      <p>Hi ${firstName},</p>
      <p>This is a friendly reminder that you have peer evaluations due soon:</p>

      <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #f59e0b;">
        <p style="margin: 5px 0;"><strong>Class:</strong> ${className}</p>
        ${assignmentName ? `<p style="margin: 5px 0;"><strong>Assignment:</strong> ${assignmentName}</p>` : ''}
        <p style="margin: 5px 0;"><strong>Due:</strong> ${formattedDate}</p>
        ${evaluationsRemaining ? `<p style="margin: 5px 0;"><strong>Evaluations Remaining:</strong> ${evaluationsRemaining}</p>` : ''}
      </div>

      <p>
        <a href="${APP_URL}/dashboard"
           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Complete Your Evaluations
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — PeerEvals System
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: `Reminder: Peer Evaluations Due for ${className}`,
    html,
  });
}

/**
 * Send nudge email to student who hasn't completed evaluations
 */
async function sendNudgeEmail({ student, className, assignmentName, message, instructorName }) {
  const { firstName, email } = student;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">A Message About Your Peer Evaluations</h2>
      <p>Hi ${firstName},</p>

      <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0;">
        <p style="margin: 5px 0;"><strong>Class:</strong> ${className}</p>
        ${assignmentName ? `<p style="margin: 5px 0;"><strong>Assignment:</strong> ${assignmentName}</p>` : ''}
      </div>

      ${message ? `
        <div style="background: #eff6ff; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #2563eb;">
          <p style="margin: 0; white-space: pre-wrap;">${message}</p>
        </div>
      ` : `
        <p>You have incomplete peer evaluations that need your attention. Please log in and complete them as soon as possible.</p>
      `}

      <p>
        <a href="${APP_URL}/dashboard"
           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Complete Your Evaluations
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — ${instructorName || 'Your Instructor'}
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: `Action Required: Incomplete Evaluations for ${className}`,
    html,
  });
}

/**
 * Describe how soon a deadline is, for automatic reminder emails.
 * `due` is { dueAt: Date, timezone } in the class's timezone.
 */
function describeDue(due, now = new Date()) {
  const { dueAt, timezone } = due;
  const hoursLeft = (dueAt.getTime() - now.getTime()) / 3600000;
  const dayOf = (date) => date.toLocaleDateString('en-CA', { timeZone: timezone });
  const time = dueAt.toLocaleTimeString('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' });

  const relative = hoursLeft <= 1
    ? 'in less than an hour'
    : hoursLeft >= 36
      ? `in about ${Math.round(hoursLeft / 24)} days`
      : `in about ${Math.round(hoursLeft)} hours`;

  // Early reminders (the 24h milestone and beyond) read as a heads-up and
  // name the weekday, since "today"/"tomorrow" is ambiguous around midnight
  const weekday = dueAt.toLocaleDateString('en-US', { timeZone: timezone, weekday: 'long' });
  let subjectPrefix;
  if (hoursLeft <= 1) {
    subjectPrefix = 'Due in less than an hour';
  } else if (hoursLeft < 6) {
    subjectPrefix = `Due in ${Math.round(hoursLeft)} hours`;
  } else if (hoursLeft > 13) {
    subjectPrefix = `Coming up ${weekday} at ${time}`;
  } else if (dayOf(dueAt) === dayOf(now)) {
    subjectPrefix = `Due today at ${time}`;
  } else {
    subjectPrefix = `Due tomorrow at ${time}`;
  }

  const fullDate = dueAt.toLocaleString('en-US', {
    timeZone: timezone, weekday: 'long', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  }).replace(/, (\d{1,2}:\d{2})/, ' at $1');

  return {
    subjectPrefix,
    dueLine: `${fullDate} (${relative})`,
    urgent: hoursLeft <= 3,
    relative
  };
}

/**
 * Build nudge email HTML for a student. If the student carries a `due`
 * (automatic reminders), the email states the deadline and time left.
 */
function buildNudgeEmailHtml({ student, className, assignmentName, message, instructorName }) {
  const { firstName } = student;
  const due = student.due ? describeDue(student.due) : null;

  const defaultMessage = due?.urgent
    ? `Your peer evaluations are due <strong>${due.relative}</strong> and are not complete yet. Please log in and finish them now.`
    : 'You have incomplete peer evaluations that need your attention. Please log in and complete them as soon as possible.';

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">A Message About Your Peer Evaluations</h2>
      <p>Hi ${firstName},</p>

      <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0;">
        <p style="margin: 5px 0;"><strong>Class:</strong> ${className}</p>
        ${assignmentName ? `<p style="margin: 5px 0;"><strong>Assignment:</strong> ${assignmentName}</p>` : ''}
        ${due ? `<p style="margin: 5px 0;${due.urgent ? ' color: #b91c1c;' : ''}"><strong>Due:</strong> ${due.dueLine}</p>` : ''}
      </div>

      ${message ? `
        <div style="background: #eff6ff; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #2563eb;">
          <p style="margin: 0; white-space: pre-wrap;">${message}</p>
        </div>
      ` : `
        <p>${defaultMessage}</p>
      `}

      <p>
        <a href="${APP_URL}/dashboard"
           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Complete Your Evaluations
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — ${instructorName || 'Your Instructor'}
      </p>
    </div>
  `;
}

/**
 * Send bulk nudge emails to multiple students using Resend batch API
 * Batch API allows up to 100 emails per request
 */
async function sendBulkNudge({ students, className, assignmentName, message, instructorName, subject }) {
  if (!process.env.RESEND_API_KEY) {
    console.warn('RESEND_API_KEY not set - bulk emails not sent');
    return { successful: 0, failed: students.length, total: students.length };
  }

  if (students.length === 0) {
    return { successful: 0, failed: 0, total: 0 };
  }

  // Build array of email objects for batch sending
  const emailSubject = subject || `Action Required: Incomplete Evaluations for ${className}`;
  const emails = students.map(student => {
    const html = buildNudgeEmailHtml({ student, className, assignmentName, message, instructorName });
    // Automatic reminders lead the subject with the deadline, e.g. "Due in 2 hours: ..."
    const studentSubject = student.due
      ? `${describeDue(student.due).subjectPrefix}: ${subject || `Peer evaluations for ${className}`}`
      : emailSubject;
    return {
      from: DEFAULT_FROM,
      to: [student.email],
      subject: studentSubject,
      html,
      text: stripHtml(html),
    };
  });

  // Resend batch API supports up to 100 emails per request
  // Rate limit: 2 requests/second, so we delay 600ms between batches
  const BATCH_SIZE = 100;
  const DELAY_BETWEEN_BATCHES_MS = 600;
  let successful = 0;
  let failed = 0;

  for (let i = 0; i < emails.length; i += BATCH_SIZE) {
    const batch = emails.slice(i, i + BATCH_SIZE);

    try {
      const { data, error } = await resend.batch.send(batch);

      if (error) {
        console.error('Resend batch error:', error);
        failed += batch.length;
      } else {
        // data is an array of results for each email
        successful += data?.length || batch.length;
        console.log(`Batch sent: ${data?.length || batch.length} emails`);
      }
    } catch (err) {
      console.error('Failed to send batch:', err);
      failed += batch.length;
    }

    // Delay before next batch to respect rate limit (except after the last batch)
    if (i + BATCH_SIZE < emails.length) {
      await delay(DELAY_BETWEEN_BATCHES_MS);
    }
  }

  return { successful, failed, total: students.length };
}

/**
 * Send password reset email
 */
async function sendPasswordReset({ user, temporaryPassword }) {
  const { firstName, email } = user;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Your Password Has Been Reset</h2>
      <p>Hi ${firstName},</p>
      <p>Your password has been reset by an administrator. Please use the temporary password below to log in:</p>

      <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center;">
        <p style="margin: 0; font-size: 24px; font-family: monospace; letter-spacing: 2px;">${temporaryPassword}</p>
      </div>

      <p><strong>You will be required to change your password upon login.</strong></p>

      <p>
        <a href="${APP_URL}/login"
           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Log In Now
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        If you did not request this reset, please contact your administrator immediately.
      </p>

      <p style="color: #666; font-size: 14px;">
        — PeerEvals System
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: 'Your PeerEvals Password Has Been Reset',
    html,
  });
}

/**
 * Send welcome email to new user
 */
async function sendWelcomeEmail({ user, temporaryPassword }) {
  const { firstName, email, role } = user;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Welcome to PeerEvals!</h2>
      <p>Hi ${firstName},</p>
      <p>An account has been created for you on PeerEvals${role === 'student' ? ' for peer evaluation submissions' : ''}.</p>

      <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0;">
        <p style="margin: 5px 0;"><strong>Email:</strong> ${email}</p>
        <p style="margin: 5px 0;"><strong>Temporary Password:</strong></p>
        <p style="margin: 10px 0; font-size: 20px; font-family: monospace; letter-spacing: 2px;">${temporaryPassword}</p>
      </div>

      <p><strong>You will be required to change your password upon your first login.</strong></p>

      <p>
        <a href="${APP_URL}/login"
           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Log In Now
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — The PeerEvals Team
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: 'Welcome to PeerEvals - Your Account is Ready',
    html,
  });
}

/**
 * Send enrollment notification to an existing user added to a class
 */
async function sendClassEnrollmentEmail({ user, className }) {
  const { firstName, email } = user;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">You've Been Enrolled in a New Class</h2>
      <p>Hi ${firstName},</p>
      <p>You have been enrolled in <strong>${className}</strong> on PeerEvals.</p>

      <p>Log in to view your class and any upcoming evaluations.</p>

      <p>
        <a href="${APP_URL}/login"
           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Go to PeerEvals
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — The PeerEvals Team
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: `PeerEvals - You've been enrolled in ${className}`,
    html,
  });
}

/**
 * Build reminder email HTML for a student
 */
function buildReminderEmailHtml({ student, className, dueDate, assignmentName, evaluationsRemaining }) {
  const { firstName } = student;
  const formattedDate = new Date(dueDate).toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Evaluation Reminder</h2>
      <p>Hi ${firstName},</p>
      <p>This is a friendly reminder that you have peer evaluations due soon:</p>

      <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #f59e0b;">
        <p style="margin: 5px 0;"><strong>Class:</strong> ${className}</p>
        ${assignmentName ? `<p style="margin: 5px 0;"><strong>Assignment:</strong> ${assignmentName}</p>` : ''}
        <p style="margin: 5px 0;"><strong>Due:</strong> ${formattedDate}</p>
        ${evaluationsRemaining ? `<p style="margin: 5px 0;"><strong>Evaluations Remaining:</strong> ${evaluationsRemaining}</p>` : ''}
      </div>

      <p>
        <a href="${APP_URL}/dashboard"
           style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">
          Complete Your Evaluations
        </a>
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — PeerEvals System
      </p>
    </div>
  `;
}

/**
 * Send bulk reminder emails to multiple students using Resend batch API
 */
async function sendBulkReminders({ students, className, dueDate, assignmentName }) {
  if (!process.env.RESEND_API_KEY) {
    console.warn('RESEND_API_KEY not set - bulk reminders not sent');
    return { successful: 0, failed: students.length, total: students.length };
  }

  if (students.length === 0) {
    return { successful: 0, failed: 0, total: 0 };
  }

  // Build array of email objects for batch sending
  const emails = students.map(student => {
    const html = buildReminderEmailHtml({ student, className, dueDate, assignmentName });
    return {
      from: DEFAULT_FROM,
      to: [student.email],
      subject: `Reminder: Peer Evaluations Due for ${className}`,
      html,
      text: stripHtml(html),
    };
  });

  // Resend batch API supports up to 100 emails per request
  // Rate limit: 2 requests/second, so we delay 600ms between batches
  const BATCH_SIZE = 100;
  const DELAY_BETWEEN_BATCHES_MS = 600;
  let successful = 0;
  let failed = 0;

  for (let i = 0; i < emails.length; i += BATCH_SIZE) {
    const batch = emails.slice(i, i + BATCH_SIZE);

    try {
      const { data, error } = await resend.batch.send(batch);

      if (error) {
        console.error('Resend batch error:', error);
        failed += batch.length;
      } else {
        successful += data?.length || batch.length;
        console.log(`Reminder batch sent: ${data?.length || batch.length} emails`);
      }
    } catch (err) {
      console.error('Failed to send reminder batch:', err);
      failed += batch.length;
    }

    // Delay before next batch to respect rate limit (except after the last batch)
    if (i + BATCH_SIZE < emails.length) {
      await delay(DELAY_BETWEEN_BATCHES_MS);
    }
  }

  return { successful, failed, total: students.length };
}

/**
 * Send evaluation completion confirmation
 */
async function sendEvaluationConfirmation({ student, className, assignmentName, phase }) {
  const { firstName, email } = student;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #16a34a;">Evaluation Submitted Successfully</h2>
      <p>Hi ${firstName},</p>
      <p>Your peer evaluation has been successfully submitted.</p>

      <div style="background: #f0fdf4; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #16a34a;">
        <p style="margin: 5px 0;"><strong>Class:</strong> ${className}</p>
        ${assignmentName ? `<p style="margin: 5px 0;"><strong>Assignment:</strong> ${assignmentName}</p>` : ''}
        ${phase ? `<p style="margin: 5px 0;"><strong>Phase:</strong> ${phase}</p>` : ''}
        <p style="margin: 5px 0;"><strong>Submitted:</strong> ${new Date().toLocaleString()}</p>
      </div>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — PeerEvals System
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: `Evaluation Submitted: ${className}`,
    html,
  });
}

/**
 * Notify teacher/instructor about nudge/reminder emails that were sent
 */
async function notifyTeacherOfNudges({ teacherEmail, teacherName, className, students, isReminder = false }) {
  const type = isReminder ? 'Reminder' : 'Nudge';
  const studentList = students.map(s => `• ${s.firstName} ${s.lastName} (${s.email})`).join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">${type} Emails Sent</h2>
      <p>Hi ${teacherName},</p>
      <p>${students.length} ${isReminder ? 'reminder' : 'nudge'} email${students.length === 1 ? ' was' : 's were'} sent to students in <strong>${className}</strong>:</p>

      <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0; white-space: pre-wrap; font-size: 14px;">
${studentList}
      </div>

      <p style="color: #666; font-size: 14px;">
        Sent at: ${new Date().toLocaleString('en-US', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          timeZoneName: 'short',
        })}
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — PeerEvals System
      </p>
    </div>
  `;

  return sendEmail({
    to: teacherEmail,
    subject: `${type} Emails Sent: ${students.length} student${students.length === 1 ? '' : 's'} in ${className}`,
    html,
  });
}

/**
 * Daily digest of the automatic reminders sent to a teacher's students
 * over the past 24 hours, grouped by class
 */
async function sendTeacherReminderDigest({ teacherEmail, teacherName, classes }) {
  const totalStudents = classes.reduce((n, c) => n + c.students.length, 0);
  const formatTime = (date, timeZone) => date.toLocaleString('en-US', {
    timeZone, weekday: 'short', hour: 'numeric', minute: '2-digit'
  });

  const classSections = classes.map(c => `
      <h3 style="color: #1a1a1a; margin: 24px 0 8px;">${escapeHtml(c.className)}</h3>
      <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
        ${c.students.map(s => `
        <tr style="border-bottom: 1px solid #eee;">
          <td style="padding: 6px 8px 6px 0; vertical-align: top;">
            ${escapeHtml(s.firstName)} ${escapeHtml(s.lastName)}<br>
            <span style="color: #888;">${escapeHtml(s.email)}</span>
          </td>
          <td style="padding: 6px 8px; vertical-align: top;">${s.items.map(escapeHtml).join(', ')}</td>
          <td style="padding: 6px 0; vertical-align: top; color: #666;">${s.sentTimes.map(t => formatTime(t, c.timezone)).join('<br>')}</td>
        </tr>`).join('')}
      </table>`).join('');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Daily Reminder Summary</h2>
      <p>Hi ${escapeHtml(teacherName)},</p>
      <p>In the past 24 hours, automatic reminders went to ${totalStudents} student${totalStudents === 1 ? '' : 's'} with evaluations still incomplete:</p>
      ${classSections}
      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — PeerEvals System
      </p>
    </div>
  `;

  const classLabel = classes.length === 1 ? classes[0].className : `${classes.length} classes`;
  return sendEmail({
    to: teacherEmail,
    subject: `Daily Reminder Summary: ${totalStudents} student${totalStudents === 1 ? '' : 's'} in ${classLabel}`,
    html,
  });
}

/**
 * Notify a teacher that a paper review round failed to auto-start its
 * review period (e.g. not enough papers were submitted by the deadline)
 */
async function notifyTeacherOfAutoStartFailure({ teacherEmail, teacherName, className, assignmentName, reason }) {
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Paper Review Could Not Auto-Start</h2>
      <p>Hi ${teacherName},</p>
      <p>
        The submission deadline for <strong>${assignmentName}</strong> in <strong>${className}</strong>
        has passed, but the review period could not start automatically:
      </p>

      <div style="background: #fdecea; color: #611a15; padding: 16px 20px; border-radius: 8px; margin: 20px 0; font-size: 14px;">
        ${reason}
      </div>

      <p>
        You can start the review period manually once this is resolved, from the assignment's
        paper review settings.
      </p>

      <p style="color: #666; font-size: 14px; margin-top: 30px;">
        — PeerEvals System
      </p>
    </div>
  `;

  return sendEmail({
    to: teacherEmail,
    subject: `Action Needed: Paper Review Didn't Auto-Start for ${assignmentName}`,
    html,
  });
}

/**
 * Send forgot password email with reset link
 */
async function sendForgotPasswordEmail({ user, resetToken }) {
  const { firstName, email } = user;
  const resetUrl = `${APP_URL}/reset-password?token=${resetToken}`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Password Reset Request</h2>
      <p>Hi ${firstName || 'there'},</p>
      <p>We received a request to reset your password. Click the button below to create a new password:</p>

      <p style="margin: 30px 0;">
        <a href="${resetUrl}"
           style="display: inline-block; background: #2563eb; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: 500;">
          Reset Password
        </a>
      </p>

      <p style="color: #666; font-size: 14px;">
        This link will expire in 1 hour.
      </p>

      <p style="color: #666; font-size: 14px;">
        If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.
      </p>

      <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;" />

      <p style="color: #999; font-size: 12px;">
        If the button doesn't work, copy and paste this link into your browser:<br />
        <a href="${resetUrl}" style="color: #2563eb; word-break: break-all;">${resetUrl}</a>
      </p>

      <p style="color: #666; font-size: 14px;">
        — PeerEvals System
      </p>
    </div>
  `;

  return sendEmail({
    to: email,
    subject: 'Reset Your PeerEvals Password',
    html,
  });
}

module.exports = {
  sendPendingInstructorDigest,
  sendEmail,
  notifyAdminNewInstructor,
  notifyAdminInstructorFeedback,
  notifyInstructorApproved,
  notifyInstructorRejected,
  sendEvaluationReminder,
  sendNudgeEmail,
  sendBulkNudge,
  sendBulkReminders,
  sendPasswordReset,
  sendForgotPasswordEmail,
  sendWelcomeEmail,
  sendClassEnrollmentEmail,
  sendEvaluationConfirmation,
  notifyTeacherOfNudges,
  sendTeacherReminderDigest,
  notifyTeacherOfAutoStartFailure,
};
