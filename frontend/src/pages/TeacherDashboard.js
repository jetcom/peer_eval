import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import ChangePasswordModal from '../components/ChangePasswordModal';
import AccountModal from '../components/AccountModal';
import ProgressTab from '../components/admin/ProgressTab';
import AssignmentsTab from '../components/admin/AssignmentsTab';
import EvaluatorsTab from '../components/admin/EvaluatorsTab';
import ReportsTab from '../components/admin/ReportsTab';
import ManageExtensionsModal from '../components/admin/ManageExtensionsModal';
import ClassSettingsPanel from '../components/admin/ClassSettingsPanel';
import TemplatesTab from '../components/admin/TemplatesTab';
import EditStudentModal from '../components/admin/EditStudentModal';
import ClassRoster from '../components/admin/ClassRoster';
import CsvImportPreviewModal from '../components/admin/CsvImportPreviewModal';
import FeedbackModal from '../components/admin/FeedbackModal';
import TutorialsModal from '../components/admin/TutorialsModal';
import ClassSelector from '../components/admin/ClassSelector';
import NewClassModal from '../components/admin/NewClassModal';
import UploadStudentsModal from '../components/admin/UploadStudentsModal';
import NewGroupModal from '../components/admin/NewGroupModal';
function TeacherDashboard() {
  const { user, logout, mustChangePassword } = useAuth();
  const { darkMode, toggleDarkMode } = useTheme();
  const navigate = useNavigate();
  const [classes, setClasses] = useState([]);
  const [selectedClass, setSelectedClass] = useState(null);
  const [students, setStudents] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [evaluations, setEvaluations] = useState([]);
  const [finalCommentsData, setFinalCommentsData] = useState([]);
  const [assignmentEvaluations, setAssignmentEvaluations] = useState(null);
  const [paperReviewData, setPaperReviewData] = useState(null);
  // True from a class switch until that class's evaluations have arrived, so
  // the Evaluators and Reports tabs can say so instead of looking empty
  const [classDataLoading, setClassDataLoading] = useState(false);

  // Form states
  const [newClass, setNewClass] = useState({ name: '', section: '', semester: '' });
  const [newGroup, setNewGroup] = useState({ name: '' });
  const [activeTab, setActiveTab] = useState('progress');
  const [editingClass, setEditingClass] = useState(null);
  const [editingStudent, setEditingStudent] = useState(null);
  const [topLevelView, setTopLevelView] = useState('classes'); // 'classes' or 'templates'
  const [sendEmailsOnUpload, setSendEmailsOnUpload] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showNewClass, setShowNewClass] = useState(false);
  const [showUploadStudents, setShowUploadStudents] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  // Admins only: narrow the page to one instructor's classes ('' = everyone's)
  const [viewAsInstructor, setViewAsInstructor] = useState('');
  // The approval email links to /teacher?tutorials=1
  const [searchParams] = useSearchParams();
  const [showTutorials, setShowTutorials] = useState(() => searchParams.has('tutorials'));
  const [reportGroup, setReportGroup] = useState('all');
  const [showExtensionsModal, setShowExtensionsModal] = useState(false);
  const [pendingCsvFile, setPendingCsvFile] = useState(null);
  const [csvPreview, setCsvPreview] = useState(null);
  const fileInputRef = useRef(null);
  const classDataRequest = useRef(0);
  // The class whose students/groups/evaluations are held in state
  const loadedClassRef = useRef(null);

  const fetchClasses = useCallback(async () => {
    try {
      const res = await axios.get('/api/classes');
      setClasses(res.data);
      // Pick the first class only when none is chosen yet. Reading the
      // current choice here, rather than depending on it, keeps choosing a
      // class from fetching the class list (and the class's data) a second time
      if (res.data.length > 0) {
        setSelectedClass(current => current || res.data[0].id);
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to load classes' });
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchClassData = useCallback(async () => {
    // Only the latest request may fill the page: a reply for a class the
    // user has since switched away from is dropped, so one class's groups
    // and students never appear under another
    const request = ++classDataRequest.current;
    const stale = () => request !== classDataRequest.current;
    // An assignment-based class also needs its assignment evaluations and
    // paper reviews; everything is requested at once rather than in turn
    const currentClass = classes.find(c => c.id === selectedClass);
    const isAssignments = currentClass?.evaluation_mode === 'assignments';
    const noData = { data: null };
    try {
      const [studentsRes, groupsRes, evalsRes, finalCommentsRes, assignmentEvalsRes, paperReviewRes] = await Promise.all([
        axios.get(`/api/classes/${selectedClass}/students`),
        axios.get(`/api/classes/${selectedClass}/groups`),
        axios.get(`/api/evaluations/all?class_id=${selectedClass}`),
        axios.get(`/api/evaluations/all-final-comments?class_id=${selectedClass}`),
        !isAssignments ? noData : axios.get(`/api/assignments/evaluations/admin/${selectedClass}`).catch(err => {
          console.error('Failed to fetch assignment evaluations:', err);
          return noData;
        }),
        !isAssignments ? noData : axios.get(`/api/paper-review/class/${selectedClass}/report`).catch(err => {
          console.error('Failed to fetch paper review report:', err.response?.status, err.response?.data);
          return noData;
        })
      ]);
      if (stale()) return;
      setStudents(studentsRes.data);
      setGroups(groupsRes.data);
      setEvaluations(evalsRes.data);
      setFinalCommentsData(finalCommentsRes.data);
      setAssignmentEvaluations(assignmentEvalsRes.data);
      // Without assignment evaluations the paper reviews are not shown either
      setPaperReviewData(assignmentEvalsRes.data ? paperReviewRes.data : null);
    } catch (err) {
      if (stale()) return;
      setMessage({ type: 'error', text: 'Failed to load class data' });
    }
    // Until the class list is in, its evaluation mode is unknown and this
    // runs again; only then is the class's data complete
    if (currentClass) setClassDataLoading(false);
  }, [selectedClass, classes]);

  useEffect(() => {
    fetchClasses();
  }, [fetchClasses]);

  useEffect(() => {
    // On a switch, empty the previous class's data rather than show it
    // under the new class's name until the new data arrives
    if (loadedClassRef.current !== selectedClass) {
      loadedClassRef.current = selectedClass;
      setStudents([]);
      setGroups([]);
      setEvaluations([]);
      setFinalCommentsData([]);
      setAssignmentEvaluations(null);
      setPaperReviewData(null);
      setClassDataLoading(!!selectedClass);
    }
    if (selectedClass) {
      fetchClassData();
    }
  }, [selectedClass, fetchClassData]);

  const handleCreateClass = async (e) => {
    e.preventDefault();
    try {
      const res = await axios.post('/api/classes', newClass);
      setNewClass({ name: '', section: '', semester: '' });
      setShowNewClass(false);
      setMessage({ type: 'success', text: 'Class created successfully' });
      fetchClasses();
      setSelectedClass(res.data.id);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to create class' });
    }
  };

  const handleDeleteClass = async (id) => {
    if (!window.confirm('Are you sure? This will delete all students, groups, and evaluations in this class.')) return;
    try {
      await axios.delete(`/api/classes/${id}`);
      setMessage({ type: 'success', text: 'Class deleted' });
      if (selectedClass === id) {
        setSelectedClass(null);
      }
      fetchClasses();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to delete class' });
    }
  };

  const handleEditClass = async (classData) => {
    try {
      // Fetch full class details, instructors, and enrolled users
      const [classRes, instructorsRes, studentsRes] = await Promise.all([
        axios.get(`/api/classes/${classData.id}`),
        axios.get(`/api/classes/${classData.id}/instructors`),
        axios.get(`/api/classes/${classData.id}/students`)
      ]);

      // Filter enrolled users to only teachers/admins
      const enrolledTeachers = studentsRes.data.filter(u => u.role === 'teacher' || u.role === 'admin');

      // Fetch assignments if this is an assignment-based class
      let assignments = [];
      if (classRes.data.evaluation_mode === 'assignments') {
        try {
          const assignmentsRes = await axios.get(`/api/assignments/class/${classData.id}`);
          assignments = assignmentsRes.data;
        } catch (err) {
          console.error('Failed to fetch assignments:', err);
        }
      }

      setEditingClass({
        ...classRes.data,
        has_final_evaluation: classRes.data.has_final_evaluation === 1 || classRes.data.has_final_evaluation === true,
        allow_late: classRes.data.allow_late === 1 || classRes.data.allow_late === true,
        include_self_eval: classRes.data.include_self_eval === 1 || classRes.data.include_self_eval === true,
        show_groups: classRes.data.show_groups === 1 || classRes.data.show_groups === true,
        instructor_ids: instructorsRes.data.map(i => i.id),
        enrolledTeachers: enrolledTeachers,
        assignments: assignments
      });
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to load class settings' });
    }
  };

  const handleUpdateClass = async (e) => {
    if (e) e.preventDefault();
    try {
      const classData = {
        name: editingClass.name,
        section: editingClass.section || null,
        semester: editingClass.semester || null,
        evaluation_mode: editingClass.evaluation_mode || 'phases',
        num_phases: editingClass.num_phases || 3,
        has_final_evaluation: editingClass.has_final_evaluation ? 1 : 0,
        due_date_timezone: editingClass.due_date_timezone || null,
        instructor_ids: editingClass.instructor_ids || [],
        phase_due_dates: editingClass.phase_due_dates || {},
        min_comment_words: editingClass.min_comment_words || 0,
        allow_late: editingClass.allow_late ? 1 : 0,
        late_window_hours: editingClass.allow_late ? (editingClass.late_window_hours || 48) : 0,
        include_self_eval: editingClass.include_self_eval ? 1 : 0,
        show_groups: editingClass.show_groups ? 1 : 0,
        peer_template_id: editingClass.peer_template_id || null,
        audience_template_id: editingClass.audience_template_id || null,
        self_template_id: editingClass.self_template_id || null,
        paper_review_template_id: editingClass.paper_review_template_id || null
      };
      await axios.put(`/api/classes/${editingClass.id}`, classData);
      setMessage({ type: 'success', text: 'Class updated successfully' });
      setEditingClass(null);
      fetchClasses();
      if (selectedClass === editingClass.id) {
        fetchClassData();
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to update class' });
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    try {
      await axios.post('/api/groups', { ...newGroup, class_id: selectedClass });
      setNewGroup({ name: '' });
      setShowNewGroup(false);
      setMessage({ type: 'success', text: 'Group created successfully' });
      fetchClassData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to create group' });
    }
  };

  const buildUploadMessage = (data) => {
    const allFailed = data.errors?.length > 0 && data.created === 0 && data.enrolled === 0;
    let messageText = allFailed
      ? 'Upload failed — no students were enrolled.'
      : `Uploaded: ${data.enrolled} enrolled, ${data.created} new users created.`;
    if (data.group_changes > 0) {
      messageText += ` Updated ${data.group_changes} group assignment${data.group_changes !== 1 ? 's' : ''}.`;
    }
    if (data.names_updated > 0) {
      messageText += ` Updated ${data.names_updated} student name${data.names_updated !== 1 ? 's' : ''}.`;
    }
    if (data.emails_sent > 0) {
      messageText += ` Sent ${data.emails_sent} welcome email${data.emails_sent !== 1 ? 's' : ''}.`;
    }
    if (data.errors?.length > 0) {
      const errorDetails = data.errors.slice(0, 5).map(e =>
        `${e.email || 'unknown'}: ${e.error}`
      ).join('; ');
      const moreErrors = data.errors.length > 5 ? ` (and ${data.errors.length - 5} more)` : '';
      messageText += ` ${data.errors.length} error${data.errors.length !== 1 ? 's' : ''}: ${errorDetails}${moreErrors}`;
    }
    return { type: allFailed ? 'error' : 'success', text: messageText };
  };

  const handleFileSelected = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploading(true);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('preview', 'true');

    try {
      const res = await axios.post(`/api/classes/${selectedClass}/upload-students`, formData);
      setPendingCsvFile(file);
      setCsvPreview(res.data);
      setShowUploadStudents(false); // the preview modal takes over
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to read CSV' });
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    setUploading(false);
  };

  const handleConfirmCsvImport = async () => {
    setUploading(true);
    const formData = new FormData();
    formData.append('file', pendingCsvFile);
    formData.append('send_emails', sendEmailsOnUpload);

    try {
      const res = await axios.post(`/api/classes/${selectedClass}/upload-students`, formData);
      setMessage(buildUploadMessage(res.data));
      fetchClassData();
      // The import can turn on groups for the class and changes its student count
      fetchClasses();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to upload' });
    }

    setUploading(false);
    setPendingCsvFile(null);
    setCsvPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCancelCsvImport = () => {
    setPendingCsvFile(null);
    setCsvPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleAddToGroup = async (userId, groupId) => {
    try {
      await axios.post(`/api/groups/${groupId}/members`, { userId });
      setMessage({ type: 'success', text: 'Student added to group' });
      fetchClassData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to add to group' });
    }
  };

  const handleSendInvite = async (userId, studentName) => {
    try {
      await axios.post(`/api/classes/${selectedClass}/students/${userId}/send-invite`);
      setMessage({ type: 'success', text: `Enrollment email sent to ${studentName}.` });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to send invite' });
    }
  };

  const handleSendAllInvites = async () => {
    const studentCount = students.filter(s => s.role === 'student').length;
    if (!window.confirm(`Send enrollment/invite emails to all ${studentCount} students in this class?`)) return;
    try {
      const res = await axios.post(`/api/classes/${selectedClass}/students/send-invites`);
      setMessage({ type: 'success', text: res.data.message });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to send invites' });
    }
  };

  const handleBulkResetPasswords = async () => {
    const neverLoggedIn = students.filter(s => s.role === 'student' && s.must_change_password === 1);
    if (neverLoggedIn.length === 0) return;
    if (!window.confirm(`Reset passwords and send credential emails to ${neverLoggedIn.length} student${neverLoggedIn.length !== 1 ? 's' : ''} who have never logged in?`)) return;
    try {
      const res = await axios.post(`/api/classes/${selectedClass}/students/bulk-reset-passwords`);
      setMessage({ type: 'success', text: res.data.message });
      fetchClassData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to reset passwords' });
    }
  };

  const handleEditStudent = (student) => {
    setEditingStudent({ id: student.id, first_name: student.first_name, last_name: student.last_name });
  };

  const handleUpdateStudent = async (e) => {
    e.preventDefault();
    try {
      await axios.put(`/api/classes/${selectedClass}/students/${editingStudent.id}`, {
        first_name: editingStudent.first_name,
        last_name: editingStudent.last_name
      });
      setMessage({ type: 'success', text: 'Student updated successfully.' });
      setEditingStudent(null);
      fetchClassData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to update student' });
    }
  };

  const handleRemoveStudent = async (userId, studentName) => {
    if (!window.confirm(`Remove ${studentName} from this class? This will unenroll them but not delete their account.`)) return;
    try {
      await axios.delete(`/api/classes/${selectedClass}/students/${userId}`);
      setMessage({ type: 'success', text: `${studentName} removed from class.` });
      fetchClassData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to remove student' });
    }
  };

  const handleBulkRemove = async (userIds, onDone) => {
    if (userIds.length === 0) return;
    if (!window.confirm(`Remove ${userIds.length} student${userIds.length !== 1 ? 's' : ''} from this class? This will unenroll them but not delete their accounts.`)) return;
    try {
      await axios.post(`/api/classes/${selectedClass}/students/bulk-remove`, { user_ids: userIds });
      setMessage({ type: 'success', text: `Removed ${userIds.length} student${userIds.length !== 1 ? 's' : ''} from class.` });
      if (onDone) onDone();
      fetchClassData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to remove students' });
    }
  };

  const handleResetPassword = async (userId, studentName) => {
    if (!window.confirm(`Send a password reset email to ${studentName}?`)) return;

    try {
      await axios.post(`/api/classes/${selectedClass}/students/${userId}/reset-password`);
      setMessage({ type: 'success', text: `Password reset email sent to ${studentName}.` });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to reset password' });
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  if (loading) {
    return <div className="loading">Loading...</div>;
  }

  const currentClass = classes.find(c => c.id === selectedClass);

  // An admin's class list holds every instructor's classes. "View as" shows
  // only the ones a chosen instructor would see, i.e. those they teach. The
  // admin stays signed in as themselves throughout.
  const isAdmin = user?.role === 'admin';
  const instructorOptions = isAdmin
    ? [...new Map(classes.filter(c => c.teacher_id).map(c => [String(c.teacher_id), c.teacher_name || c.teacher_email || `Instructor ${c.teacher_id}`])).entries()]
        .sort((a, b) => a[1].localeCompare(b[1]))
    : [];
  const visibleClasses = isAdmin && viewAsInstructor
    ? classes.filter(c => String(c.teacher_id) === viewAsInstructor)
    : classes;

  const handleViewAsChange = (instructorId) => {
    setViewAsInstructor(instructorId);
    const visible = instructorId ? classes.filter(c => String(c.teacher_id) === instructorId) : classes;
    if (!visible.some(c => c.id === selectedClass)) {
      setSelectedClass(visible.length > 0 ? visible[0].id : null);
    }
  };

  return (
    <div>
      {mustChangePassword && <ChangePasswordModal />}
      <div className="header">
        <h1>Teacher Dashboard</h1>
        <div className="header-right">
          <span>Welcome, {user?.name}</span>
          <button className="theme-toggle" onClick={toggleDarkMode}>
            {darkMode ? 'Light' : 'Dark'}
          </button>
          <button className="btn btn-secondary" onClick={() => setShowHelp(true)}>
            Help
          </button>
          <button className="btn btn-secondary" onClick={() => setShowTutorials(true)}>
            Tutorials
          </button>
          <button className="btn btn-secondary" onClick={() => setShowFeedback(true)}>
            Feedback
          </button>
          <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>
            View as Student
          </button>
          {/* Admins reach this page through Teacher View on the Admin Dashboard */}
          {user?.role === 'admin' && (
            <button className="btn btn-secondary" onClick={() => navigate('/admin')}>
              Admin View
            </button>
          )}
          <button className="btn btn-secondary" onClick={() => setShowAccount(true)}>
            Account
          </button>
          <button className="btn btn-secondary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>
      {showAccount && <AccountModal onClose={() => setShowAccount(false)} />}

      {showFeedback && (
        <FeedbackModal darkMode={darkMode} onClose={() => setShowFeedback(false)} />
      )}

      {showNewClass && (
        <NewClassModal
          darkMode={darkMode}
          newClass={newClass}
          setNewClass={setNewClass}
          onSubmit={handleCreateClass}
          onClose={() => {
            setShowNewClass(false);
            setNewClass({ name: '', section: '', semester: '' });
          }}
        />
      )}

      {showTutorials && (
        <TutorialsModal darkMode={darkMode} onClose={() => setShowTutorials(false)} />
      )}

      {/* Help Modal */}
      {showHelp && (
        <div
          onClick={() => setShowHelp(false)}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: darkMode ? '#1a1a1a' : '#fff',
              color: darkMode ? '#e0e0e0' : '#2c3e50',
              padding: '30px',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '700px',
              maxHeight: '85vh',
              overflow: 'auto',
              border: darkMode ? '1px solid #333' : '1px solid #e0e0e0',
              boxShadow: darkMode ? '0 20px 60px rgba(0,0,0,0.5)' : '0 20px 60px rgba(0,0,0,0.15)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ margin: 0 }}>Teacher Dashboard Help</h2>
              <button
                onClick={() => setShowHelp(false)}
                style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: darkMode ? '#fff' : '#000' }}
              >
                &times;
              </button>
            </div>

            <div style={{ lineHeight: '1.7' }}>
              <p style={{ marginTop: 0 }}>
                Prefer to watch?{' '}
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => { setShowHelp(false); setShowTutorials(true); }}
                >
                  Open the video tutorials
                </button>
              </p>
              <h3 style={{ color: '#3498db', marginTop: 0 }}>Getting Started</h3>
              <ol style={{ paddingLeft: '20px' }}>
                <li><strong>Create a class</strong> with the <strong>+ New Class</strong> button at the top of this page</li>
                <li><strong>Upload students</strong> via CSV (Students tab) or add them individually</li>
                <li><strong>Set up evaluation templates</strong> (Templates tab) to define your rubric criteria</li>
                <li><strong>Configure class settings</strong> (choose the class, then click Class Settings) to assign templates and set due dates</li>
              </ol>

              <h3 style={{ color: '#3498db' }}>Inviting Students</h3>
              <ul style={{ paddingLeft: '20px' }}>
                <li><strong>Send All Invites:</strong> Go to the <strong>Students</strong> tab and click the <strong>"Send All Invites"</strong> button to email all enrolled students with login instructions</li>
                <li><strong>Individual invite:</strong> Click <strong>"Send Invite"</strong> next to any student's name</li>
                <li><strong>On CSV upload:</strong> Check the "Send notification emails" checkbox before uploading to automatically email new students</li>
              </ul>

              <h3 style={{ color: '#3498db' }}>Managing Assignments</h3>
              <ul style={{ paddingLeft: '20px' }}>
                <li><strong>Create assignments:</strong> Click <strong>Class Settings</strong>, go to the <strong>Assignments</strong> tab, and add assignments with evaluation types and due dates</li>
                <li><strong>Delete assignments:</strong> In Settings &gt; Assignments, click the <strong>Delete</strong> button on any assignment</li>
                <li><strong>Assign rubric/template:</strong> When creating an assignment, each eval type has a <strong>template dropdown</strong> to select which rubric to use. You can also set a class-wide default in Settings &gt; Templates</li>
              </ul>

              <h3 style={{ color: '#3498db' }}>Managing Templates (Rubrics)</h3>
              <ul style={{ paddingLeft: '20px' }}>
                <li>Switch to the <strong>Templates</strong> view (top tab) to create, edit, or delete evaluation templates</li>
                <li>Templates define the criteria students use to evaluate each other</li>
                <li>System templates cannot be deleted but can be cloned and modified</li>
              </ul>

              <h3 style={{ color: '#3498db' }}>Tracking Progress</h3>
              <ul style={{ paddingLeft: '20px' }}>
                <li>The <strong>Progress</strong> tab shows which students have completed their evaluations</li>
                <li>Use the <strong>"Who Needs a Nudge?"</strong> section to select students and send reminder emails</li>
              </ul>

              <h3 style={{ color: '#3498db' }}>Other Actions</h3>
              <ul style={{ paddingLeft: '20px' }}>
                <li><strong>Reset student password:</strong> Click <strong>"Reset Password"</strong> next to their name in the Students tab</li>
                <li><strong>View as student:</strong> Click <strong>"View as Student"</strong> in the header, then select a student to see their dashboard</li>
              </ul>
            </div>

            <div style={{ marginTop: '20px', textAlign: 'right' }}>
              <button className="btn btn-primary" onClick={() => setShowHelp(false)}>Got it</button>
            </div>
          </div>
        </div>
      )}

      <div className="container">
        {message.text && (
          <div className={`message ${message.type}`}>{message.text}</div>
        )}

        {/* Top-level view toggle */}
        <div className="card" style={{ marginBottom: '1rem' }}>
          <div className="tabs">
            <button
              className={`tab ${topLevelView === 'classes' ? 'active' : ''}`}
              onClick={() => setTopLevelView('classes')}
            >
              Classes
            </button>
            <button
              className={`tab ${topLevelView === 'templates' ? 'active' : ''}`}
              onClick={() => setTopLevelView('templates')}
            >
              Templates
            </button>
          </div>
        </div>

        {topLevelView === 'templates' ? (
          <TemplatesTab darkMode={darkMode} />
        ) : (
          <>
        {isAdmin && instructorOptions.length > 0 && (
          <div className="card" style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <label htmlFor="view-as-instructor" style={{ fontWeight: 600 }}>View as instructor</label>
            <select
              id="view-as-instructor"
              value={viewAsInstructor}
              onChange={(e) => handleViewAsChange(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: '6px', minWidth: '220px' }}
            >
              <option value="">All instructors (admin view)</option>
              {instructorOptions.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
            <span style={{ fontSize: '0.85rem', color: darkMode ? '#a0a0a0' : '#666' }}>
              {viewAsInstructor
                ? 'Showing only the classes this instructor sees. You are still signed in as yourself.'
                : 'Pick an instructor to see only their classes.'}
            </span>
          </div>
        )}

        <ClassSelector
          darkMode={darkMode}
          classes={visibleClasses}
          showInstructor={isAdmin && !viewAsInstructor}
          selectedClass={selectedClass ? String(selectedClass) : ''}
          setSelectedClass={(id) => setSelectedClass(Number(id))}
          onEditClass={handleEditClass}
          onCreateClass={() => setShowNewClass(true)}
          onDeleteClass={(c) => handleDeleteClass(c.id)}
        />

        {visibleClasses.length === 0 && (
          <div className="card">
            <h2>Welcome to PeerEval</h2>
            <p>You have no classes yet. Click <strong>+ New Class</strong> above to create your first one.</p>
            <p>
              New here?{' '}
              <button className="btn btn-primary btn-sm" onClick={() => setShowTutorials(true)}>
                Watch the video tutorials
              </button>
            </p>
          </div>
        )}

        {selectedClass && currentClass && (
          <>
            <div className="card">
              <h2>Managing: {currentClass.name} {currentClass.section && `(${currentClass.section})`}</h2>
              <div className="tabs">
                <button
                  className={`tab ${activeTab === 'progress' ? 'active' : ''}`}
                  onClick={() => setActiveTab('progress')}
                >
                  Progress
                </button>
                {currentClass?.evaluation_mode === 'assignments' && (
                  <button
                    className={`tab ${activeTab === 'assignments' ? 'active' : ''}`}
                    onClick={() => setActiveTab('assignments')}
                  >
                    Assignments
                  </button>
                )}
                <button
                  className={`tab ${activeTab === 'reports' ? 'active' : ''}`}
                  onClick={() => setActiveTab('reports')}
                >
                  Reports
                </button>
                <button
                  className={`tab ${activeTab === 'evaluators' ? 'active' : ''}`}
                  onClick={() => setActiveTab('evaluators')}
                >
                  Evaluators
                </button>
                {!!currentClass?.show_groups && (
                  <button
                    className={`tab ${activeTab === 'groups' ? 'active' : ''}`}
                    onClick={() => setActiveTab('groups')}
                  >
                    Groups ({groups.length})
                  </button>
                )}
                <button
                  className={`tab ${activeTab === 'students' ? 'active' : ''}`}
                  onClick={() => setActiveTab('students')}
                >
                  Students ({students.length})
                </button>
              </div>
            </div>

            {activeTab === 'progress' && (
              <ProgressTab
                darkMode={darkMode}
                selectedClass={selectedClass?.toString()}
                classes={classes}
                classStudents={students}
                classGroups={groups}
                evaluations={evaluations}
                finalCommentsData={finalCommentsData}
                assignmentEvaluations={assignmentEvaluations}
                onGoToAssignments={() => setActiveTab('assignments')}
              />
            )}

            {activeTab === 'assignments' && currentClass?.evaluation_mode === 'assignments' && (
              <AssignmentsTab
                darkMode={darkMode}
                classId={selectedClass}
                classStudents={students}
                classGroups={groups}
              />
            )}

            {activeTab === 'students' && (
              <ClassRoster
                darkMode={darkMode}
                students={students}
                groups={groups}
                showGroups={!!currentClass?.show_groups}
                splitNameColumns
                onEditStudent={handleEditStudent}
                onSendInvite={handleSendInvite}
                onResetPassword={handleResetPassword}
                onRemoveStudent={handleRemoveStudent}
                onAddToGroup={handleAddToGroup}
                onBulkRemove={handleBulkRemove}
                onBulkResetPasswords={handleBulkResetPasswords}
                onSendAllInvites={handleSendAllInvites}
                headerActions={
                  <button
                    className={students.length === 0 ? 'btn btn-primary' : 'btn btn-secondary'}
                    onClick={() => setShowUploadStudents(true)}
                    style={{ fontSize: '0.85rem', padding: '8px 16px' }}
                  >
                    Upload CSV
                  </button>
                }
                emptyMessage="No students yet. Click Upload CSV to add your class list."
                resetKey={selectedClass}
              />
            )}

            {!!currentClass?.show_groups && activeTab === 'groups' && (
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '15px' }}>
                  <h2 style={{ margin: 0 }}>Groups ({groups.length})</h2>
                  <button
                    className="btn btn-secondary"
                    onClick={() => setShowNewGroup(true)}
                    style={{ fontSize: '0.85rem', padding: '8px 16px' }}
                  >
                    + New Group
                  </button>
                </div>
                {groups.length === 0 ? (
                  <p>No groups yet. They are created when a CSV upload has a group column, or with + New Group.</p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '12px' }}>
                    {groups.map(group => (
                      <div key={group.id} style={{ padding: '15px', background: darkMode ? '#16213e' : '#f8f9fa', borderRadius: '8px' }}>
                        <h3 style={{ margin: '0 0 4px 0' }}>{group.name}</h3>
                        <p style={{ margin: 0, fontSize: '0.85rem', color: darkMode ? '#a0a0a0' : '#666' }}>
                          {group.member_count ?? group.members?.length ?? 0} members
                        </p>
                        {group.members?.length > 0 && (
                          <ul style={{ margin: '8px 0 0', paddingLeft: '18px', fontSize: '0.9rem', lineHeight: 1.5 }}>
                            {group.members.map(m => (
                              <li key={m.id}>{m.last_name}, {m.first_name}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'evaluators' && (
              <EvaluatorsTab
                key={selectedClass}
                darkMode={darkMode}
                selectedClass={selectedClass?.toString()}
                classes={classes}
                classStudents={students}
                classGroups={groups}
                evaluations={evaluations}
                finalCommentsData={finalCommentsData}
                assignmentEvaluations={assignmentEvaluations}
                paperReviewData={paperReviewData}
                loading={classDataLoading}
                onManageExtensions={() => setShowExtensionsModal(true)}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsTab
                darkMode={darkMode}
                selectedClass={selectedClass?.toString()}
                classes={classes}
                classStudents={students}
                classGroups={groups}
                evaluations={evaluations}
                finalCommentsData={finalCommentsData}
                reportGroup={reportGroup}
                setReportGroup={setReportGroup}
                assignmentEvaluations={assignmentEvaluations}
                paperReviewData={paperReviewData}
                loading={classDataLoading}
              />
            )}
          </>
        )}

        {/* Class Settings Panel */}
        {editingClass && (
          <ClassSettingsPanel
            darkMode={darkMode}
            editingClass={editingClass}
            setEditingClass={setEditingClass}
            onSubmit={handleUpdateClass}
            onClose={() => setEditingClass(null)}
          />
        )}

        {showUploadStudents && (
          <UploadStudentsModal
            darkMode={darkMode}
            sendEmails={sendEmailsOnUpload}
            setSendEmails={setSendEmailsOnUpload}
            uploading={uploading}
            fileInputRef={fileInputRef}
            onFileSelected={handleFileSelected}
            onClose={() => setShowUploadStudents(false)}
          />
        )}

        {showNewGroup && (
          <NewGroupModal
            darkMode={darkMode}
            newGroup={newGroup}
            setNewGroup={setNewGroup}
            onSubmit={handleCreateGroup}
            onClose={() => {
              setShowNewGroup(false);
              setNewGroup({ name: '' });
            }}
          />
        )}

        {csvPreview && (
          <CsvImportPreviewModal
            darkMode={darkMode}
            preview={csvPreview}
            fileName={pendingCsvFile?.name}
            uploading={uploading}
            onConfirm={handleConfirmCsvImport}
            onCancel={handleCancelCsvImport}
          />
        )}

        {editingStudent && (
          <EditStudentModal
            darkMode={darkMode}
            editingStudent={editingStudent}
            setEditingStudent={setEditingStudent}
            onSubmit={handleUpdateStudent}
            onClose={() => setEditingStudent(null)}
          />
        )}

        {showExtensionsModal && selectedClass && (
          <ManageExtensionsModal
            darkMode={darkMode}
            classId={selectedClass}
            classStudents={students}
            onClose={() => setShowExtensionsModal(false)}
            onSave={() => {
              setMessage({ type: 'success', text: 'Extensions saved successfully' });
            }}
          />
        )}
          </>
        )}
      </div>
    </div>
  );
}

export default TeacherDashboard;
