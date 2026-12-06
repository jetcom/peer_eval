import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import ChangePasswordModal from '../components/ChangePasswordModal';
import AccountModal from '../components/AccountModal';
import CreateClassModal from '../components/admin/CreateClassModal';
import ClassWizard from '../components/admin/ClassWizard';
import ClassSettingsPanel from '../components/admin/ClassSettingsPanel';
import ManageMembersModal from '../components/admin/ManageMembersModal';
import ManageExtensionsModal from '../components/admin/ManageExtensionsModal';
import UsersTab from '../components/admin/UsersTab';
import GroupsTab from '../components/admin/GroupsTab';
import EvaluatorsTab from '../components/admin/EvaluatorsTab';
import ReportsTab from '../components/admin/ReportsTab';
import ProgressTab from '../components/admin/ProgressTab';
import AssignmentsTab from '../components/admin/AssignmentsTab';
import TemplatesTab from '../components/admin/TemplatesTab';
import NudgeTemplatesTab from '../components/admin/NudgeTemplatesTab';
import ActivityLogsTab from '../components/admin/ActivityLogsTab';
import QuickStats from '../components/admin/QuickStats';
import ClassSelector from '../components/admin/ClassSelector';
import PendingInstructorsTab from '../components/admin/PendingInstructorsTab';
import CopyClassModal from '../components/admin/CopyClassModal';
import CoursesTab from '../components/admin/CoursesTab';
import FeedbackTab from '../components/admin/FeedbackTab';
import FeedbackModal from '../components/admin/FeedbackModal';
import EditStudentModal from '../components/admin/EditStudentModal';
import CsvImportPreviewModal from '../components/admin/CsvImportPreviewModal';

function AdminDashboard() {
  const { user, logout, mustChangePassword } = useAuth();
  const { darkMode, toggleDarkMode } = useTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => {
    const tab = searchParams.get('tab') || localStorage.getItem('adminActiveTab') || 'progress';
    // The Evaluators tab used to be called Evaluations; old links and saved tabs still land on it
    if (tab === 'evaluations') return 'evaluators';
    // Feedback is a section of the Instructors tab; emails link to ?tab=feedback
    if (tab === 'feedback') return 'instructors';
    return tab;
  });
  const [users, setUsers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [evaluations, setEvaluations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState({ type: '', text: '' });

  // Form states
  const [newUser, setNewUser] = useState({ email: '', password: '', first_name: '', last_name: '', role: 'student' });
  const [newGroup, setNewGroup] = useState({ name: '' });
  const [newClass, setNewClass] = useState({ name: '', section: '', semester: '', teacher_id: '', num_phases: 3, has_final_evaluation: true, instructor_ids: [], phase_due_dates: {}, min_comment_words: 0 });
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [groupMembers, setGroupMembers] = useState([]);
  const [reportGroup, setReportGroup] = useState('all');
  const [selectedClass, setSelectedClass] = useState(() => {
    return localStorage.getItem('adminSelectedClass') || '';
  });
  const [classGroups, setClassGroups] = useState([]);
  // The class whose groups/students/evaluations are held in state
  const loadedClassRef = useRef(null);
  const [classStudents, setClassStudents] = useState([]);
  const [showCreateClassModal, setShowCreateClassModal] = useState(false);
  const [showClassWizard, setShowClassWizard] = useState(false);
  const [showManageMembersModal, setShowManageMembersModal] = useState(false);
  const [showEditClassModal, setShowEditClassModal] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [editingStudent, setEditingStudent] = useState(null);
  // eslint-disable-next-line no-unused-vars
  const [showClassDropdown, setShowClassDropdown] = useState(false);
  const [showExtensionsModal, setShowExtensionsModal] = useState(false);
  const [showArchivedClasses, setShowArchivedClasses] = useState(false);
  const [archivedClasses, setArchivedClasses] = useState([]);
  const [finalCommentsData, setFinalCommentsData] = useState([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState([]);
  const [assignmentEvaluations, setAssignmentEvaluations] = useState(null);
  const [paperReviewData, setPaperReviewData] = useState(null);
  // True from a class switch until that class's evaluations have arrived, so
  // the Evaluators and Reports tabs can say so instead of looking empty
  const [classDataLoading, setClassDataLoading] = useState(false);
  const [uploadedCredentials, setUploadedCredentials] = useState([]);
  const [sendEmailsOnUpload, setSendEmailsOnUpload] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [showCopyClassModal, setShowCopyClassModal] = useState(false);
  const [copyingClass, setCopyingClass] = useState(null);
  const [pendingInstructorCount, setPendingInstructorCount] = useState(0);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [feedbackVersion, setFeedbackVersion] = useState(0); // bumped to reload the Feedback tab
  const [pendingCsvFile, setPendingCsvFile] = useState(null);
  const [csvPreview, setCsvPreview] = useState(null);
  const fileInputRef = useRef(null);

  const showGroups = !!classes?.find(c => c.id === parseInt(selectedClass))?.show_groups;
  const isAssignmentClass = classes?.find(c => c.id === parseInt(selectedClass))?.evaluation_mode === 'assignments';

  useEffect(() => {
    fetchData();
    if (user?.role === 'admin') {
      fetchPendingInstructorCount();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save selectedClass to localStorage when it changes
  useEffect(() => {
    if (selectedClass) {
      localStorage.setItem('adminSelectedClass', selectedClass);
    } else {
      localStorage.removeItem('adminSelectedClass');
    }
  }, [selectedClass]);

  // Save activeTab to localStorage when it changes
  useEffect(() => {
    localStorage.setItem('adminActiveTab', activeTab);
  }, [activeTab]);

  // The full user list is only searched on the Users tab (adding an existing
  // user to a class), so it is loaded when that tab is opened
  useEffect(() => {
    if (activeTab !== 'users') return;
    let stale = false;
    axios.get('/api/users')
      .then(res => { if (!stale) setUsers(res.data); })
      .catch(err => console.error('Failed to fetch users:', err));
    return () => { stale = true; };
  }, [activeTab]);

  // Fetch class-specific data when selectedClass changes
  useEffect(() => {
    // A reply for a class the user has since switched away from is dropped,
    // so one class's groups and students never appear under another
    let stale = false;
    // On a switch, empty the previous class's data rather than show it
    // under the new class's name until the new data arrives
    if (loadedClassRef.current !== selectedClass) {
      loadedClassRef.current = selectedClass;
      setClassGroups([]);
      setClassStudents([]);
      setEvaluations([]);
      setFinalCommentsData([]);
      setAssignmentEvaluations(null);
      setPaperReviewData(null);
      setClassDataLoading(!!selectedClass);
    }
    const fetchClassData = async () => {
      if (!selectedClass) {
        setClassGroups([]);
        setClassStudents([]);
        setEvaluations([]);
        setFinalCommentsData([]);
        setAssignmentEvaluations(null);
        setPaperReviewData(null);
        return;
      }
      // Wait for the class list: until it is in, the class's evaluation mode
      // is unknown, and this effect runs again when it arrives
      if (classes.length === 0) return;
      // An assignment-based class also needs its assignment evaluations and
      // paper reviews; everything is requested at once rather than in turn
      const currentClass = classes.find(c => c.id.toString() === selectedClass);
      const isAssignments = currentClass?.evaluation_mode === 'assignments';
      const noData = { data: null };
      try {
        // Only this class's evaluations are loaded, never every class's
        const [groupsRes, studentsRes, evalsRes, finalCommentsRes, assignmentEvalsRes, paperReviewRes] = await Promise.all([
          axios.get(`/api/classes/${selectedClass}/groups`),
          axios.get(`/api/classes/${selectedClass}/students`),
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
        if (stale) return;
        setClassGroups(groupsRes.data);
        setClassStudents(studentsRes.data);
        setEvaluations(evalsRes.data);
        setFinalCommentsData(finalCommentsRes.data);
        setAssignmentEvaluations(assignmentEvalsRes.data);
        // Without assignment evaluations the paper reviews are not shown either
        setPaperReviewData(assignmentEvalsRes.data ? paperReviewRes.data : null);
      } catch (err) {
        if (stale) return;
        console.error('Failed to fetch class data:', err);
        setMessage({ type: 'error', text: 'Failed to load class data. Please refresh the page.' });
      }
      // Until the class list is in, its evaluation mode is unknown and this
      // effect will run again; only then is the class's data complete
      if (currentClass) setClassDataLoading(false);
    };
    fetchClassData();
    return () => { stale = true; };
  }, [selectedClass, classes]);

  const fetchData = async () => {
    try {
      // Only the class list is loaded up front. A new class list re-runs the
      // class effect above, which reloads the selected class's own data; the
      // user list is only needed on the Users tab.
      const [classesRes, usersRes] = await Promise.all([
        axios.get('/api/classes'),
        activeTab === 'users' ? axios.get('/api/users') : null
      ]);
      setClasses(classesRes.data);
      if (usersRes) setUsers(usersRes.data);

      // Validate stored selectedClass - if it doesn't exist in the classes list, clear it
      if (selectedClass) {
        const classExists = classesRes.data.some(c => c.id.toString() === selectedClass);
        if (!classExists) {
          setSelectedClass('');
        }
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to load data' });
    } finally {
      setLoading(false);
    }
  };

  const fetchPendingInstructorCount = async () => {
    try {
      const res = await axios.get('/api/users/pending-teachers');
      setPendingInstructorCount(res.data.length);
    } catch (err) {
      console.error('Failed to fetch pending instructors:', err);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      const response = await axios.post('/api/users', newUser);
      const createdUser = response.data;

      // If a class is selected and the user is a student, also enroll them in the class
      if (selectedClass && newUser.role === 'student') {
        try {
          await axios.post(`/api/classes/${selectedClass}/students`, { user_id: createdUser.id });
          // Refresh class students
          const studentsRes = await axios.get(`/api/classes/${selectedClass}/students`);
          setClassStudents(studentsRes.data);
          setMessage({ type: 'success', text: `User created and added to class` });
        } catch (enrollErr) {
          // User created but enrollment failed
          setMessage({ type: 'success', text: 'User created (but failed to add to class)' });
        }
      } else {
        setMessage({ type: 'success', text: 'User created successfully' });
      }

      setNewUser({ email: '', password: '', first_name: '', last_name: '', role: 'student' });
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to create user' });
    }
  };

  const buildUploadMessage = (data) => {
    const allFailed = data.errors?.length > 0 && data.created === 0 && data.enrolled === 0;
    let messageText = allFailed
      ? 'Upload failed — no students were enrolled.'
      : `Created ${data.created} new users, enrolled ${data.enrolled} total.`;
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

  const handleCsvFileSelected = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!selectedClass) {
      setMessage({ type: 'error', text: 'Please select a class from the header first' });
      e.target.value = '';
      return;
    }

    setUploading(true);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('preview', 'true');

    try {
      const res = await axios.post(`/api/classes/${selectedClass}/upload-students`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setPendingCsvFile(file);
      setCsvPreview(res.data);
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
      const res = await axios.post(`/api/classes/${selectedClass}/upload-students`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setMessage(buildUploadMessage(res.data));
      // Store generated credentials to display (only for new users)
      if (res.data.credentials && res.data.credentials.length > 0) {
        setUploadedCredentials(res.data.credentials);
      } else {
        setUploadedCredentials([]);
      }
      if (res.data.errors.length > 0) {
        console.log('CSV Upload Errors:', res.data.errors);
      }
      fetchData();
      // Refresh class-specific data
      const [groupsRes, studentsRes] = await Promise.all([
        axios.get(`/api/classes/${selectedClass}/groups`),
        axios.get(`/api/classes/${selectedClass}/students`)
      ]);
      setClassGroups(groupsRes.data);
      setClassStudents(studentsRes.data);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to upload CSV' });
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

  const handleDeleteUser = async (id) => {
    if (!window.confirm('Are you sure you want to delete this user?')) return;
    try {
      await axios.delete(`/api/users/${id}`);
      setMessage({ type: 'success', text: 'User deleted' });
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to delete user' });
    }
  };

  const handleResetPassword = async (userId, userName) => {
    if (!window.confirm(`Send a password reset email to ${userName}?`)) return;

    try {
      await axios.post(`/api/users/${userId}/reset-password`);
      setMessage({ type: 'success', text: `Password reset email sent to ${userName}.` });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to reset password' });
    }
  };

  const handleSendInvite = async (userId, userName) => {
    if (!selectedClass) {
      setMessage({ type: 'error', text: 'Please select a class first' });
      return;
    }
    try {
      await axios.post(`/api/classes/${selectedClass}/students/${userId}/send-invite`);
      setMessage({ type: 'success', text: `Enrollment email sent to ${userName}.` });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to send invite' });
    }
  };

  const handleSendAllInvites = async () => {
    if (!selectedClass) {
      setMessage({ type: 'error', text: 'Please select a class first' });
      return;
    }
    const studentCount = classStudents.filter(s => s.role === 'student').length;
    if (!window.confirm(`Send enrollment/invite emails to all ${studentCount} students in this class?`)) return;
    try {
      const res = await axios.post(`/api/classes/${selectedClass}/students/send-invites`);
      setMessage({ type: 'success', text: res.data.message });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to send invites' });
    }
  };

  const handleAddToClass = async (userId, userName) => {
    if (!selectedClass) {
      setMessage({ type: 'error', text: 'Please select a class first' });
      return;
    }

    try {
      await axios.post(`/api/classes/${selectedClass}/students`, { user_id: userId });
      setMessage({ type: 'success', text: `${userName} added to class` });
      // Refresh class students
      const studentsRes = await axios.get(`/api/classes/${selectedClass}/students`);
      setClassStudents(studentsRes.data);
      // Clear search results after adding
      setUserSearchResults(userSearchResults.filter(u => u.id !== userId));
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to add to class' });
    }
  };

  const handleUserSearch = (query) => {
    setUserSearchQuery(query);
    if (query.length < 2) {
      setUserSearchResults([]);
      return;
    }

    const lowerQuery = query.toLowerCase();
    const results = users.filter(u =>
      // Not already in the class
      !classStudents.some(s => s.id === u.id) &&
      // Match search query
      (u.email.toLowerCase().includes(lowerQuery) ||
       u.first_name.toLowerCase().includes(lowerQuery) ||
       u.last_name.toLowerCase().includes(lowerQuery) ||
       `${u.first_name} ${u.last_name}`.toLowerCase().includes(lowerQuery) ||
       `${u.last_name}, ${u.first_name}`.toLowerCase().includes(lowerQuery))
    ).slice(0, 10); // Limit to 10 results

    setUserSearchResults(results);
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
      const studentsRes = await axios.get(`/api/classes/${selectedClass}/students`);
      setClassStudents(studentsRes.data);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to update student' });
    }
  };

  const handleRemoveFromClass = async (userId, userName) => {
    if (!window.confirm(`Remove ${userName} from this class?`)) return;

    try {
      await axios.delete(`/api/classes/${selectedClass}/students/${userId}`);
      setMessage({ type: 'success', text: `${userName} removed from class` });
      // Refresh class students
      const studentsRes = await axios.get(`/api/classes/${selectedClass}/students`);
      setClassStudents(studentsRes.data);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to remove from class' });
    }
  };

  const fetchArchivedClasses = async () => {
    try {
      const res = await axios.get('/api/classes?include_archived=true');
      const archived = res.data.filter(c => c.archived === 1);
      setArchivedClasses(archived);
    } catch (err) {
      console.error('Failed to fetch archived classes:', err);
    }
  };

  const handleArchiveClass = async (classId) => {
    try {
      await axios.put(`/api/classes/${classId}/archive`, { archived: true });
      setMessage({ type: 'success', text: 'Class archived successfully' });
      setShowEditClassModal(false);
      setEditingClass(null);
      // If the archived class was selected, clear the selection
      if (selectedClass === classId.toString()) {
        setSelectedClass('');
      }
      fetchData();
      fetchArchivedClasses();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to archive class' });
    }
  };

  const handleRestoreClass = async (classId) => {
    try {
      await axios.put(`/api/classes/${classId}/archive`, { archived: false });
      setMessage({ type: 'success', text: 'Class restored successfully' });
      fetchData();
      fetchArchivedClasses();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to restore class' });
    }
  };

  const handleCreateClass = async (e) => {
    e.preventDefault();
    try {
      const classData = {
        name: newClass.name,
        section: newClass.section || null,
        semester: newClass.semester || null,
        num_phases: newClass.num_phases || 3,
        has_final_evaluation: newClass.has_final_evaluation ? 1 : 0,
        due_date_timezone: newClass.due_date_timezone || null,
        instructor_ids: newClass.instructor_ids && newClass.instructor_ids.length > 0 ? newClass.instructor_ids : null,
        phase_due_dates: newClass.phase_due_dates || {},
        min_comment_words: newClass.min_comment_words || 0
      };
      // If teacher_id is specified and not empty, include it
      if (newClass.teacher_id) {
        classData.teacher_id = parseInt(newClass.teacher_id);
      }
      const res = await axios.post('/api/classes', classData);
      setNewClass({ name: '', section: '', semester: '', teacher_id: '', num_phases: 3, has_final_evaluation: true, instructor_ids: [], phase_due_dates: {}, min_comment_words: 0 });
      setMessage({ type: 'success', text: 'Class created successfully' });
      setShowCreateClassModal(false);
      fetchData();
      // Select the newly created class
      setSelectedClass(res.data.id.toString());
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to create class' });
    }
  };

  const handleCreateClassFromWizard = async (wizardData) => {
    // Transform wizard data to API format
    const classData = {
      name: wizardData.name,
      section: wizardData.section || null,
      semester: wizardData.semester || null,
      evaluation_mode: wizardData.evaluation_mode || 'phases',
      num_phases: wizardData.evaluation_mode === 'phases' ? (wizardData.num_phases || 3) : 0,
      has_final_evaluation: wizardData.evaluation_mode === 'phases' ? (wizardData.has_final_evaluation ? 1 : 0) : 0,
      due_date_timezone: wizardData.due_date_timezone || null,
      instructor_ids: wizardData.instructor_ids && wizardData.instructor_ids.length > 0 ? wizardData.instructor_ids : null,
      phase_due_dates: wizardData.phase_due_dates || {},
      min_comment_words: wizardData.min_comment_words || 0,
      allow_late: wizardData.allow_late ? 1 : 0,
      late_window_hours: wizardData.allow_late ? (wizardData.late_window_hours || 48) : 0,
      include_self_eval: wizardData.include_self_eval ? 1 : 0,
      peer_template_id: wizardData.peer_template_id || null,
      audience_template_id: wizardData.audience_template_id || null,
      self_template_id: wizardData.self_template_id || null,
      paper_review_template_id: wizardData.paper_review_template_id || null,
      assignments: wizardData.assignments || []
    };

    const res = await axios.post('/api/classes', classData);
    setMessage({ type: 'success', text: 'Class created successfully' });
    setShowClassWizard(false);
    fetchData();
    // Select the newly created class
    setSelectedClass(res.data.id.toString());
  };

  const handleEditClass = async (e) => {
    e.preventDefault();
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
      setShowEditClassModal(false);
      setEditingClass(null);
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to update class' });
    }
  };

  const openEditClassModal = async (classItem) => {
    try {
      // Fetch full class details (including phase_due_dates), instructors, and enrolled users
      const [classRes, instructorsRes, studentsRes] = await Promise.all([
        axios.get(`/api/classes/${classItem.id}`),
        axios.get(`/api/classes/${classItem.id}/instructors`),
        axios.get(`/api/classes/${classItem.id}/students`)
      ]);

      // Filter enrolled users to only teachers/admins
      const enrolledTeachers = studentsRes.data.filter(u => u.role === 'teacher' || u.role === 'admin');

      // Fetch assignments if this is an assignment-based class
      let assignments = [];
      if (classRes.data.evaluation_mode === 'assignments') {
        try {
          const assignmentsRes = await axios.get(`/api/assignments/class/${classItem.id}`);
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
      setShowEditClassModal(true);
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to load class data' });
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    if (!selectedClass) {
      setMessage({ type: 'error', text: 'Please select a class first' });
      return;
    }
    try {
      await axios.post('/api/groups', { ...newGroup, class_id: selectedClass });
      setNewGroup({ name: '' });
      setMessage({ type: 'success', text: 'Group created successfully' });
      fetchData();
      // Refresh class-specific data
      const groupsRes = await axios.get(`/api/classes/${selectedClass}/groups`);
      setClassGroups(groupsRes.data);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to create group' });
    }
  };

  const handleSelectGroup = async (groupId) => {
    setSelectedGroup(groupId);
    // Get members from classGroups which already has the data
    const group = classGroups.find(g => g.id === groupId);
    setGroupMembers(group?.members || []);
    setShowManageMembersModal(true);
  };

  const handleAddMember = async (groupId, userId) => {
    try {
      await axios.post(`/api/groups/${groupId}/members`, { userId });
      setMessage({ type: 'success', text: 'Member added to group' });
      // Refresh class groups to get updated members
      const groupsRes = await axios.get(`/api/classes/${selectedClass}/groups`);
      setClassGroups(groupsRes.data);
      // Update groupMembers for the modal
      const updatedGroup = groupsRes.data.find(g => g.id === groupId);
      setGroupMembers(updatedGroup?.members || []);
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to add member' });
    }
  };

  const handleRemoveMember = async (groupId, userId) => {
    try {
      await axios.delete(`/api/groups/${groupId}/members/${userId}`);
      setMessage({ type: 'success', text: 'Member removed from group' });
      // Refresh class groups to get updated members
      const groupsRes = await axios.get(`/api/classes/${selectedClass}/groups`);
      setClassGroups(groupsRes.data);
      // Update groupMembers for the modal
      const updatedGroup = groupsRes.data.find(g => g.id === groupId);
      setGroupMembers(updatedGroup?.members || []);
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to remove member' });
    }
  };

  const handleDeleteGroup = async (id) => {
    if (!window.confirm('Are you sure you want to delete this group?')) return;
    try {
      await axios.delete(`/api/groups/${id}`);
      setMessage({ type: 'success', text: 'Group deleted' });
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to delete group' });
    }
  };

  const handleCopyClass = async (sourceClassId, formData) => {
    try {
      const res = await axios.post(`/api/classes/${sourceClassId}/copy`, formData);
      setMessage({ type: 'success', text: 'Class copied successfully!' });
      setShowCopyClassModal(false);
      setCopyingClass(null);
      fetchData();
      // Select the newly created class
      setSelectedClass(res.data.id.toString());
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to copy class' });
    }
  };

  const openCopyClassModal = (classData) => {
    setCopyingClass(classData);
    setShowCopyClassModal(true);
  };

  const handleBulkRemoveStudents = async (userIds, onDone) => {
    if (!selectedClass) return;
    if (!window.confirm(`Remove ${userIds.length} student${userIds.length !== 1 ? 's' : ''} from this class? This will unenroll them but not delete their accounts.`)) return;
    try {
      await axios.post(`/api/classes/${selectedClass}/students/bulk-remove`, { user_ids: userIds });
      setMessage({ type: 'success', text: `Removed ${userIds.length} student${userIds.length !== 1 ? 's' : ''} from class.` });
      if (onDone) onDone();
      // Refresh class-specific data
      const [groupsRes, studentsRes] = await Promise.all([
        axios.get(`/api/classes/${selectedClass}/groups`),
        axios.get(`/api/classes/${selectedClass}/students`)
      ]);
      setClassGroups(groupsRes.data);
      setClassStudents(studentsRes.data);
      fetchData();
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to remove students' });
    }
  };

  const handleBulkResetPasswords = async () => {
    if (!selectedClass) {
      setMessage({ type: 'error', text: 'Please select a class first' });
      return;
    }
    const neverLoggedIn = classStudents.filter(s => s.role === 'student' && s.must_change_password === 1);
    if (neverLoggedIn.length === 0) return;
    if (!window.confirm(`Reset passwords and send credential emails to ${neverLoggedIn.length} student${neverLoggedIn.length !== 1 ? 's' : ''} who have never logged in?`)) return;
    try {
      const res = await axios.post(`/api/classes/${selectedClass}/students/bulk-reset-passwords`);
      setMessage({ type: 'success', text: res.data.message });
      // Refresh class students
      const studentsRes = await axios.get(`/api/classes/${selectedClass}/students`);
      setClassStudents(studentsRes.data);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to reset passwords' });
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  if (loading) {
    return <div className="loading">Loading...</div>;
  }

  return (
    <div>
      {mustChangePassword && <ChangePasswordModal />}
      <div className="header">
        <h1>Admin Dashboard</h1>
        <div className="header-right">
          <span>Welcome, {user?.first_name || user?.name}</span>
          <button className="theme-toggle" onClick={toggleDarkMode}>
            {darkMode ? 'Light' : 'Dark'}
          </button>
          <button className="btn btn-secondary" onClick={() => setShowFeedback(true)}>
            Feedback
          </button>
          <button className="btn btn-secondary" onClick={() => navigate('/teacher')}>
            Teacher View
          </button>
          <button className="btn btn-secondary" onClick={() => navigate('/dashboard')}>
            Student View
          </button>
          <button className="btn btn-secondary" onClick={() => setShowAccount(true)}>
            Account
          </button>
          <button className="btn btn-secondary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>
      {showAccount && <AccountModal onClose={() => setShowAccount(false)} />}

      {/* Modals */}
      {showFeedback && (
        <FeedbackModal
          darkMode={darkMode}
          onClose={() => {
            setShowFeedback(false);
            setFeedbackVersion(v => v + 1);
          }}
        />
      )}
      {showCreateClassModal && (
        <CreateClassModal
          darkMode={darkMode}
          newClass={newClass}
          setNewClass={setNewClass}
          currentUser={user}
          onSubmit={handleCreateClass}
          onClose={() => {
            setShowCreateClassModal(false);
            setNewClass({ name: '', section: '', semester: '', teacher_id: '', num_phases: 3, has_final_evaluation: true, instructor_ids: [], phase_due_dates: {}, min_comment_words: 0 });
          }}
        />
      )}

      {showClassWizard && (
        <ClassWizard
          darkMode={darkMode}
          currentUser={user}
          onSubmit={handleCreateClassFromWizard}
          onClose={() => setShowClassWizard(false)}
        />
      )}

      {showEditClassModal && (
        <ClassSettingsPanel
          darkMode={darkMode}
          editingClass={editingClass}
          setEditingClass={setEditingClass}
          onSubmit={handleEditClass}
          onClose={() => {
            setShowEditClassModal(false);
            setEditingClass(null);
          }}
          onArchive={handleArchiveClass}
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

      {showManageMembersModal && (
        <ManageMembersModal
          darkMode={darkMode}
          selectedGroup={selectedGroup}
          classGroups={classGroups}
          groupMembers={groupMembers}
          classStudents={classStudents}
          onClose={() => {
            setShowManageMembersModal(false);
            setSelectedGroup(null);
          }}
          onAddMember={handleAddMember}
          onRemoveMember={handleRemoveMember}
        />
      )}

      {showExtensionsModal && selectedClass && (
        <ManageExtensionsModal
          darkMode={darkMode}
          classId={selectedClass}
          classStudents={classStudents}
          onClose={() => setShowExtensionsModal(false)}
          onSave={() => {
            setMessage({ type: 'success', text: 'Extensions saved successfully' });
          }}
        />
      )}

      {showCopyClassModal && copyingClass && (
        <CopyClassModal
          darkMode={darkMode}
          sourceClass={copyingClass}
          onSubmit={handleCopyClass}
          onClose={() => {
            setShowCopyClassModal(false);
            setCopyingClass(null);
          }}
        />
      )}

      <div className="container">
        {message.text && (
          <div className={`message ${message.type}`}>{message.text}</div>
        )}

        {/* Class Selector */}
        <ClassSelector
          darkMode={darkMode}
          classes={classes}
          selectedClass={selectedClass}
          setSelectedClass={setSelectedClass}
          archivedClasses={archivedClasses}
          showArchivedClasses={showArchivedClasses}
          setShowArchivedClasses={setShowArchivedClasses}
          onFetchArchivedClasses={fetchArchivedClasses}
          onRestoreClass={handleRestoreClass}
          onEditClass={openEditClassModal}
          onCreateClass={() => setShowClassWizard(true)}
          onCopyClass={openCopyClassModal}
          showInstructor={user?.role === 'admin'}
        />

        {/* Quick Stats Overview */}
        <QuickStats
          selectedClass={selectedClass}
          classes={classes}
          classStudents={classStudents}
          classGroups={classGroups}
          evaluations={evaluations}
          finalCommentsData={finalCommentsData}
          assignmentEvaluations={assignmentEvaluations}
          onNavigate={setActiveTab}
          currentUserRole={user?.role}
        />

        <div className="admin-tabs">
          <button
            className={`admin-tab ${activeTab === 'progress' ? 'active' : ''}`}
            onClick={() => setActiveTab('progress')}
          >
            Progress
          </button>
          {isAssignmentClass && (
            <button
              className={`admin-tab ${activeTab === 'assignments' ? 'active' : ''}`}
              onClick={() => setActiveTab('assignments')}
            >
              Assignments
            </button>
          )}
          <button
            className={`admin-tab ${activeTab === 'reports' ? 'active' : ''}`}
            onClick={() => setActiveTab('reports')}
          >
            Reports
          </button>
          <button
            className={`admin-tab ${activeTab === 'evaluators' ? 'active' : ''}`}
            onClick={() => setActiveTab('evaluators')}
          >
            Evaluators
          </button>
          {showGroups && (
            <button
              className={`admin-tab ${activeTab === 'groups' ? 'active' : ''}`}
              onClick={() => setActiveTab('groups')}
            >
              Groups
            </button>
          )}
          <button
            className={`admin-tab ${activeTab === 'users' ? 'active' : ''}`}
            onClick={() => setActiveTab('users')}
          >
            Users
          </button>
          <button
            className={`admin-tab ${activeTab === 'templates' ? 'active' : ''}`}
            onClick={() => setActiveTab('templates')}
          >
            Templates
          </button>
          <button
            className={`admin-tab ${activeTab === 'email' ? 'active' : ''}`}
            onClick={() => setActiveTab('email')}
          >
            Email
          </button>
          <button
            className={`admin-tab ${activeTab === 'activity' ? 'active' : ''}`}
            onClick={() => setActiveTab('activity')}
          >
            Activity
          </button>
          {user?.role === 'admin' && (
            <button
              className={`admin-tab ${activeTab === 'courses' ? 'active' : ''}`}
              onClick={() => setActiveTab('courses')}
            >
              Courses
            </button>
          )}
          {user?.role === 'admin' && (
            <button
              className={`admin-tab ${activeTab === 'instructors' ? 'active' : ''}`}
              onClick={() => setActiveTab('instructors')}
            >
              Instructors
              {pendingInstructorCount > 0 && (
                <span className="tab-badge">{pendingInstructorCount}</span>
              )}
            </button>
          )}
        </div>

        {activeTab === 'users' && (
          <UsersTab
            darkMode={darkMode}
            selectedClass={selectedClass}
            classes={classes}
            users={users}
            classStudents={classStudents}
            classGroups={classGroups}
            newUser={newUser}
            setNewUser={setNewUser}
            uploadedCredentials={uploadedCredentials}
            setUploadedCredentials={setUploadedCredentials}
            sendEmailsOnUpload={sendEmailsOnUpload}
            setSendEmailsOnUpload={setSendEmailsOnUpload}
            userSearchQuery={userSearchQuery}
            setUserSearchQuery={setUserSearchQuery}
            userSearchResults={userSearchResults}
            onCreateUser={handleCreateUser}
            onUploadStudents={handleCsvFileSelected}
            fileInputRef={fileInputRef}
            uploading={uploading}
            onUserSearch={handleUserSearch}
            onAddToClass={handleAddToClass}
            onResetPassword={handleResetPassword}
            onRemoveFromClass={handleRemoveFromClass}
            onEditStudent={handleEditStudent}
            onDeleteUser={handleDeleteUser}
            onSendInvite={handleSendInvite}
            onSendAllInvites={handleSendAllInvites}
            onViewGroup={handleSelectGroup}
            onBulkRemove={handleBulkRemoveStudents}
            onBulkResetPasswords={handleBulkResetPasswords}
            currentUser={user}
          />
        )}

        {showGroups && activeTab === 'groups' && (
          <GroupsTab
            selectedClass={selectedClass}
            classes={classes}
            classGroups={classGroups}
            newGroup={newGroup}
            setNewGroup={setNewGroup}
            onCreateGroup={handleCreateGroup}
            onSelectGroup={handleSelectGroup}
            onDeleteGroup={handleDeleteGroup}
          />
        )}

        {activeTab === 'evaluators' && (
          <EvaluatorsTab
            key={selectedClass}
            darkMode={darkMode}
            selectedClass={selectedClass}
            classes={classes}
            classStudents={classStudents}
            classGroups={classGroups}
            evaluations={evaluations}
            finalCommentsData={finalCommentsData}
            assignmentEvaluations={assignmentEvaluations}
            paperReviewData={paperReviewData}
            loading={classDataLoading}
            onManageExtensions={() => setShowExtensionsModal(true)}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressTab
            darkMode={darkMode}
            selectedClass={selectedClass}
            classes={classes}
            classStudents={classStudents}
            classGroups={classGroups}
            evaluations={evaluations}
            finalCommentsData={finalCommentsData}
            assignmentEvaluations={assignmentEvaluations}
            onGoToAssignments={() => setActiveTab('assignments')}
          />
        )}

        {activeTab === 'assignments' && isAssignmentClass && (
          <AssignmentsTab
            darkMode={darkMode}
            classId={parseInt(selectedClass)}
            classStudents={classStudents}
            classGroups={classGroups}
          />
        )}

        {activeTab === 'reports' && (
          <ReportsTab
            darkMode={darkMode}
            selectedClass={selectedClass}
            classes={classes}
            classStudents={classStudents}
            classGroups={classGroups}
            evaluations={evaluations}
            finalCommentsData={finalCommentsData}
            reportGroup={reportGroup}
            setReportGroup={setReportGroup}
            assignmentEvaluations={assignmentEvaluations}
            paperReviewData={paperReviewData}
            loading={classDataLoading}
          />
        )}

        {activeTab === 'templates' && (
          <TemplatesTab
            darkMode={darkMode}
          />
        )}

        {activeTab === 'email' && (
          <NudgeTemplatesTab
            darkMode={darkMode}
          />
        )}

        {activeTab === 'activity' && (
          <ActivityLogsTab
            darkMode={darkMode}
            selectedClass={selectedClass}
            classes={classes}
          />
        )}

        {activeTab === 'courses' && user?.role === 'admin' && (
          <CoursesTab darkMode={darkMode} />
        )}

        {activeTab === 'instructors' && user?.role === 'admin' && (
          <PendingInstructorsTab
            darkMode={darkMode}
            onRefreshUsers={() => {
              fetchData();
              fetchPendingInstructorCount();
            }}
          />
        )}

        {/* Instructor feedback lives under the Instructors tab so the tab bar stays on one row */}
        {activeTab === 'instructors' && user?.role === 'admin' && (
          <FeedbackTab key={feedbackVersion} darkMode={darkMode} />
        )}
      </div>
    </div>
  );
}

export default AdminDashboard;
