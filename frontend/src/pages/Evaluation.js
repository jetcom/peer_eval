import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import ImageUpload from '../components/ImageUpload';
import { loadDrafts, storeDrafts } from '../utils/evalDrafts';
import { includesSelf, evalTargets } from '../utils/evalTargets';
const CRITERIA = [
  { key: 'contribution', label: 'Contribution', description: 'Level of contribution to the project' },
  { key: 'communication', label: 'Communication', description: 'Quality and frequency of communication' },
  { key: 'reliability', label: 'Reliability', description: 'Dependability and meeting deadlines' },
  { key: 'quality_of_work', label: 'Quality of Work', description: 'Quality and thoroughness of work produced' },
  { key: 'collaboration', label: 'Collaboration', description: 'Ability to work well with others' }
];

const LIKERT_OPTIONS = [
  { value: 1, label: 'Strongly Disagree' },
  { value: 2, label: 'Disagree' },
  { value: 3, label: 'Neutral' },
  { value: 4, label: 'Agree' },
  { value: 5, label: 'Strongly Agree' }
];

const draftScope = (classId, phase) => `phase:${classId}:${phase}`;

const isRated = (evaluation) =>
  CRITERIA.every(c => typeof evaluation?.[c.key] === 'number') &&
  typeof evaluation?.score === 'number';

const wordsIn = (text) => (text || '').trim().split(/\s+/).filter(w => w.length > 0).length;

function Evaluation() {
  const { phase } = useParams();
  const [searchParams] = useSearchParams();
  const classId = searchParams.get('class_id');
  const masqueradeUserId = searchParams.get('user_id');
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { darkMode, toggleDarkMode } = useTheme();

  // Check if this is the final evaluation (not a numbered phase)
  const isFinalEvaluation = phase === 'final';
  const [group, setGroup] = useState(null);
  const [evaluations, setEvaluations] = useState({});
  const [finalComments, setFinalComments] = useState({});
  const [finalPoints, setFinalPoints] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [masqueradeStudent, setMasqueradeStudent] = useState(null);
  const [isPastDue, setIsPastDue] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState(''); // '', 'saving', 'saved', 'error'
  const [dueDate, setDueDate] = useState(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [minCommentWords, setMinCommentWords] = useState(0);
  const [previousEvaluations, setPreviousEvaluations] = useState({});
  const [expandedPrevious, setExpandedPrevious] = useState({});
  const [evaluationIds, setEvaluationIds] = useState({}); // Map member.id -> evaluation.id
  const [attachments, setAttachments] = useState({}); // Map member.id -> attachments array
  const [imageUploadsEnabled, setImageUploadsEnabled] = useState(false);

  const autoSaveTimeoutRef = useRef(null);
  const deadlineTimeoutRef = useRef(null);
  const lastSavedDataRef = useRef(null);
  const draftScopeRef = useRef(null); // which form the loaded state belongs to

  // Who this form is filled in as, and who they evaluate: their group, with
  // or without themselves depending on the class's self-evaluation setting
  const evaluatorId = masqueradeUserId ? parseInt(masqueradeUserId) : user?.id;
  const targetsIn = useCallback(
    (g) => evalTargets(g?.members, evaluatorId, includesSelf(g?.class)),
    [evaluatorId]
  );
  const targets = useMemo(() => targetsIn(group), [targetsIn, group]);
  const selfIncluded = includesSelf(group?.class);

  // Check if viewing as another user (read-only mode) OR if evaluations are past due
  const isReadOnly = !!masqueradeUserId || isPastDue;

  // An evaluation is submitted only once it is complete: every criterion
  // rated, a score, and a comment of at least the class minimum length.
  // Until then nothing is saved as an evaluation, so the student still shows
  // as not done and keeps getting reminders.
  const isComplete = useCallback((evaluation) =>
    isRated(evaluation) && wordsIn(evaluation?.comments) >= Math.max(1, minCommentWords),
  [minCommentWords]);

  // Word count helper
  const countWords = (text) => {
    if (!text || !text.trim()) return 0;
    return text.trim().split(/\s+/).filter(word => word.length > 0).length;
  };

  // Calculate total points allocated (moved up for use in auto-save)
  const totalPoints = Object.values(finalPoints).reduce((sum, p) => sum + (p || 0), 0);

  useEffect(() => {
    const fetchData = async () => {
      try {
        // Check if image uploads are enabled
        try {
          const uploadStatusRes = await axios.get('/api/evaluations/attachments/status');
          setImageUploadsEnabled(uploadStatusRes.data.enabled);
        } catch (err) {
          console.log('Image uploads not available');
        }

        // Check if this specific phase is past due and get due date info (only for non-masquerade views)
        if (!masqueradeUserId) {
          try {
            // Pass the phase and class_id to get phase-specific read-only status
            const phaseParam = isFinalEvaluation ? 'final' : phase;
            const readOnlyRes = await axios.get(`/api/evaluations/is-read-only?phase=${phaseParam}${classId ? `&class_id=${classId}` : ''}`);
            setIsPastDue(readOnlyRes.data.isReadOnly);
            if (readOnlyRes.data.dueDate) {
              setDueDate({
                date: readOnlyRes.data.dueDate,
                timezone: readOnlyRes.data.timezone || 'America/New_York'
              });
            }
          } catch (err) {
            console.error('Failed to check read-only status:', err);
          }
        }

        // Fetch class config to get min_comment_words
        if (classId) {
          try {
            const classRes = await axios.get(`/api/classes/${classId}/config`);
            setMinCommentWords(classRes.data.min_comment_words || 0);
          } catch (err) {
            // If endpoint doesn't exist or fails, default to 0
            console.error('Failed to fetch class config:', err);
          }
        }

        // Build query params for API calls
        const params = new URLSearchParams();
        if (classId) params.set('class_id', classId);
        if (masqueradeUserId) params.set('user_id', masqueradeUserId);
        const qstr = params.toString();
        const groupUrl = `/api/groups/my/group?${qstr}`;

        if (isFinalEvaluation) {
          // For final evaluation, fetch group, final comments, AND all previous phase evaluations
          const [groupRes, finalCommentsRes, evalRes] = await Promise.all([
            axios.get(groupUrl),
            axios.get(`/api/evaluations/my-final-comments?${qstr}`),
            axios.get(`/api/evaluations/my-evaluations?${qstr}`)
          ]);

          // If masquerading, store student info for display
          if (masqueradeUserId) {
            const student = groupRes.data.members.find(m => m.id === parseInt(masqueradeUserId));
            setMasqueradeStudent(student);
          }

          setGroup(groupRes.data);
          const targets = targetsIn(groupRes.data);

          // Initialize final comments and points
          const fcMap = {};
          const fpMap = {};
          targets.forEach(member => {
            const existing = finalCommentsRes.data.find(fc => fc.evaluatee_id === member.id);
            fcMap[member.id] = existing?.comments || '';
            fpMap[member.id] = existing?.final_points || 0;
          });
          setFinalComments(fcMap);
          setFinalPoints(fpMap);
          // What was loaded is the saved baseline: only a real edit may auto-save
          lastSavedDataRef.current = JSON.stringify({ finalComments: fcMap, finalPoints: fpMap });

          // Build previous evaluations map for Final Evaluation (all phases)
          const prevEvalsMap = {};
          targets.forEach(member => {
            const memberPrevEvals = evalRes.data
              .filter(e => e.evaluatee_id === member.id)
              .sort((a, b) => a.phase - b.phase);
            if (memberPrevEvals.length > 0) {
              prevEvalsMap[member.id] = memberPrevEvals;
            }
          });
          setPreviousEvaluations(prevEvalsMap);
        } else {
          // Regular phase evaluation
          const [groupRes, evalRes] = await Promise.all([
            axios.get(groupUrl),
            axios.get(`/api/evaluations/my-evaluations?${qstr}`)
          ]);

          // If masquerading, store student info for display
          if (masqueradeUserId) {
            const student = groupRes.data.members.find(m => m.id === parseInt(masqueradeUserId));
            setMasqueradeStudent(student);
          }

          setGroup(groupRes.data);
          const targets = targetsIn(groupRes.data);

          // Initialize evaluations state from existing data
          const evalMap = {};
          const evalIdMap = {};
          const phaseEvals = evalRes.data.filter(e => e.phase === parseInt(phase));
          // Comments typed earlier for teammates not rated yet (own form only)
          const scope = !masqueradeUserId && user?.id && classId ? draftScope(classId, phase) : null;
          const drafts = scope ? await loadDrafts(user.id, scope) : {};
          draftScopeRef.current = scope;

          targets.forEach(member => {
            const existing = phaseEvals.find(e => e.evaluatee_id === member.id);
            // No pre-filled ratings: the form starts blank
            evalMap[member.id] = existing || {
              contribution: null,
              communication: null,
              reliability: null,
              quality_of_work: null,
              collaboration: null,
              score: null,
              comments: drafts[member.id] || ''
            };
            // Track evaluation ID for attachments
            if (existing?.id) {
              evalIdMap[member.id] = existing.id;
            }
          });
          setEvaluations(evalMap);
          setEvaluationIds(evalIdMap);
          // What was loaded is the saved baseline: opening the form must not
          // auto-save its pre-filled placeholder scores as a real evaluation
          lastSavedDataRef.current = JSON.stringify(evalMap);

          // Fetch attachments for existing evaluations
          const attachmentsMap = {};
          await Promise.all(
            Object.entries(evalIdMap).map(async ([memberId, evalId]) => {
              try {
                const attRes = await axios.get(`/api/evaluations/${evalId}/attachments`);
                attachmentsMap[memberId] = attRes.data;
              } catch (err) {
                console.log(`No attachments for evaluation ${evalId}`);
                attachmentsMap[memberId] = [];
              }
            })
          );
          setAttachments(attachmentsMap);

          // Build previous evaluations map for Phase 2+
          const currentPhase = parseInt(phase);
          if (currentPhase > 1) {
            const prevEvalsMap = {};
            targets.forEach(member => {
              const memberPrevEvals = evalRes.data
                .filter(e => e.evaluatee_id === member.id && e.phase < currentPhase)
                .sort((a, b) => a.phase - b.phase);
              if (memberPrevEvals.length > 0) {
                prevEvalsMap[member.id] = memberPrevEvals;
              }
            });
            setPreviousEvaluations(prevEvalsMap);
          }
        }
      } catch (err) {
        setMessage({ type: 'error', text: 'Failed to load data' });
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [phase, classId, masqueradeUserId, isFinalEvaluation, user?.id, targetsIn]);

  // Auto-save function (doesn't validate total points - just saves current state)
  const performAutoSave = useCallback(async (skipValidation = true) => {
    if (isReadOnly || !group) return false;

    // For final evaluation, skip auto-save if points validation would fail (unless forced)
    if (isFinalEvaluation && !skipValidation && totalPoints !== 23) {
      return false;
    }

    // Nothing edited since load or the last save: don't write untouched defaults
    const currentData = isFinalEvaluation
      ? JSON.stringify({ finalComments, finalPoints })
      : JSON.stringify(evaluations);
    if (currentData === lastSavedDataRef.current) return false;

    // Only complete evaluations are saved
    const completeMembers = isFinalEvaluation
      ? targets
      : targets.filter(member => isComplete(evaluations[member.id]));
    if (completeMembers.length === 0) return false;

    setAutoSaveStatus('saving');
    try {
      if (isFinalEvaluation) {
        const promises = targets.map(member =>
          axios.post('/api/evaluations/final-comments', {
            evaluatee_id: member.id,
            comments: finalComments[member.id] || '',
            final_points: finalPoints[member.id] || 0,
            class_id: classId ? parseInt(classId) : undefined
          })
        );
        await Promise.all(promises);
      } else {
        const promises = completeMembers.map(member =>
          axios.post('/api/evaluations', {
            evaluatee_id: member.id,
            phase: parseInt(phase),
            class_id: classId ? parseInt(classId) : undefined,
            ...evaluations[member.id]
          })
        );
        await Promise.all(promises);
      }
      setAutoSaveStatus('saved');
      setHasUnsavedChanges(false);
      lastSavedDataRef.current = isFinalEvaluation
        ? JSON.stringify({ finalComments, finalPoints })
        : JSON.stringify(evaluations);

      // Clear "saved" status after 3 seconds
      setTimeout(() => setAutoSaveStatus(''), 3000);
      return true;
    } catch (err) {
      console.error('Auto-save failed:', err);
      setAutoSaveStatus('error');
      return false;
    }
  }, [isReadOnly, group, targets, isFinalEvaluation, totalPoints, finalComments, finalPoints, evaluations, phase, classId, isComplete]);

  // Debounced auto-save when data changes
  useEffect(() => {
    if (isReadOnly || loading || !group) return;

    const currentData = isFinalEvaluation
      ? JSON.stringify({ finalComments, finalPoints })
      : JSON.stringify(evaluations);

    // Skip if data hasn't actually changed from last save
    if (currentData === lastSavedDataRef.current) return;

    setHasUnsavedChanges(true);

    // Clear existing timeout
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
    }

    // Set new timeout for auto-save (3 seconds after last change)
    autoSaveTimeoutRef.current = setTimeout(() => {
      performAutoSave(true);
    }, 3000);

    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current);
      }
    };
  }, [evaluations, finalComments, finalPoints, isReadOnly, loading, group, isFinalEvaluation, performAutoSave]);

  // Keep comments for teammates who aren't rated yet as a draft in this
  // browser; they reach the server with the ratings
  useEffect(() => {
    if (isReadOnly || loading || !group || isFinalEvaluation || !user?.id) return;
    // Skip while the state on screen still belongs to a previously opened form
    const scope = draftScope(classId, phase);
    if (draftScopeRef.current !== scope) return;
    const drafts = {};
    targets.forEach(member => {
      const evaluation = evaluations[member.id];
      if (!isComplete(evaluation) && evaluation?.comments) drafts[member.id] = evaluation.comments;
    });
    storeDrafts(user.id, scope, drafts);
  }, [evaluations, isReadOnly, loading, group, targets, isFinalEvaluation, user, classId, phase, isComplete]);

  // Deadline auto-save timer
  useEffect(() => {
    if (!dueDate || isReadOnly || isPastDue) return;

    const checkDeadline = () => {
      const timezone = dueDate.timezone;
      const now = new Date();
      const nowParts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      }).formatToParts(now);

      const getPart = (parts, type) => parts.find(p => p.type === type)?.value;
      const nowStr = `${getPart(nowParts, 'year')}-${getPart(nowParts, 'month')}-${getPart(nowParts, 'day')}T${getPart(nowParts, 'hour')}:${getPart(nowParts, 'minute')}`;

      // Parse due date time components
      const [dueHour, dueMin] = dueDate.date.split('T')[1].split(':').map(Number);

      // Calculate seconds until deadline
      const [nowHour, nowMin, nowSec] = [
        parseInt(getPart(nowParts, 'hour')),
        parseInt(getPart(nowParts, 'minute')),
        parseInt(getPart(nowParts, 'second'))
      ];

      // If we're on the same day as deadline
      if (nowStr.substring(0, 10) === dueDate.date.substring(0, 10)) {
        const dueTotalSec = dueHour * 3600 + dueMin * 60;
        const nowTotalSec = nowHour * 3600 + nowMin * 60 + nowSec;
        const secsUntilDeadline = dueTotalSec - nowTotalSec;

        // Auto-save 30 seconds before deadline
        if (secsUntilDeadline > 0 && secsUntilDeadline <= 30) {
          console.log('Deadline approaching! Auto-saving...');
          performAutoSave(true).then(saved => {
            if (saved) setMessage({ type: 'info', text: 'Deadline approaching - your work has been auto-saved!' });
          });
        }
      }
    };

    // Check every 10 seconds
    const intervalId = setInterval(checkDeadline, 10000);
    checkDeadline(); // Check immediately

    return () => clearInterval(intervalId);
  }, [dueDate, isReadOnly, isPastDue, performAutoSave]);

  // Cleanup timeouts on unmount
  useEffect(() => {
    const autoSaveTimeout = autoSaveTimeoutRef.current;
    const deadlineTimeout = deadlineTimeoutRef.current;
    return () => {
      if (autoSaveTimeout) clearTimeout(autoSaveTimeout);
      if (deadlineTimeout) clearTimeout(deadlineTimeout);
    };
  }, []);

  const handleCriteriaChange = (memberId, criterion, value) => {
    setEvaluations(prev => ({
      ...prev,
      [memberId]: {
        ...prev[memberId],
        [criterion]: parseInt(value)
      }
    }));
  };

  const handleScoreChange = (memberId, value) => {
    const parsed = parseInt(value);
    // An emptied field is "no score yet", not zero
    const score = Number.isNaN(parsed) ? null : Math.min(100, Math.max(0, parsed));
    setEvaluations(prev => ({
      ...prev,
      [memberId]: {
        ...prev[memberId],
        score
      }
    }));
  };

  const handleCommentsChange = (memberId, value) => {
    setEvaluations(prev => ({
      ...prev,
      [memberId]: {
        ...prev[memberId],
        comments: value
      }
    }));
  };

  const handleFinalCommentsChange = (memberId, value) => {
    setFinalComments(prev => ({
      ...prev,
      [memberId]: value
    }));
  };

  const handleFinalPointsChange = (memberId, value) => {
    const points = Math.max(0, parseInt(value) || 0);
    setFinalPoints(prev => ({
      ...prev,
      [memberId]: points
    }));
  };

  const togglePreviousComments = (memberId) => {
    setExpandedPrevious(prev => ({
      ...prev,
      [memberId]: !prev[memberId]
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage({ type: '', text: '' });

    // Validate total points = 23 for final evaluation
    if (isFinalEvaluation && totalPoints !== 23) {
      setMessage({ type: 'error', text: `Total points must equal 23. Currently: ${totalPoints}` });
      setSaving(false);
      return;
    }

    // Only complete evaluations are saved; the rest stay drafts
    const completeMembers = isFinalEvaluation
      ? []
      : targets.filter(member => isComplete(evaluations[member.id]));
    const uncompleteMembers = isFinalEvaluation
      ? []
      : targets.filter(member => !isComplete(evaluations[member.id]));
    if (!isFinalEvaluation && completeMembers.length === 0) {
      setMessage({ type: 'error', text: `Nothing to submit yet. An evaluation needs every criterion rated, a score and a comment${minCommentWords > 1 ? ` of at least ${minCommentWords} words` : ''}.` });
      setSaving(false);
      return;
    }

    // Validate minimum word count for comments
    if (minCommentWords > 0 && group?.members) {
      const membersWithInsufficientWords = [];
      if (isFinalEvaluation) {
        targets.forEach(member => {
          const wordCount = countWords(finalComments[member.id]);
          if (wordCount < minCommentWords) {
            membersWithInsufficientWords.push(`${member.first_name} ${member.last_name} (${wordCount} words)`);
          }
        });
      } else {
        completeMembers.forEach(member => {
          const wordCount = countWords(evaluations[member.id]?.comments);
          if (wordCount < minCommentWords) {
            membersWithInsufficientWords.push(`${member.first_name} ${member.last_name} (${wordCount} words)`);
          }
        });
      }
      if (membersWithInsufficientWords.length > 0) {
        setMessage({
          type: 'error',
          text: `Comments must be at least ${minCommentWords} words. Need more words for: ${membersWithInsufficientWords.join(', ')}`
        });
        setSaving(false);
        return;
      }
    }

    try {
      if (isFinalEvaluation) {
        // Save only final comments and points
        const promises = targets.map(member =>
          axios.post('/api/evaluations/final-comments', {
            evaluatee_id: member.id,
            comments: finalComments[member.id],
            final_points: finalPoints[member.id] || 0,
            class_id: classId ? parseInt(classId) : undefined
          })
        );
        await Promise.all(promises);
        setMessage({ type: 'success', text: 'Final evaluation saved successfully!' });
      } else {
        // Save evaluations for each rated member
        const promises = completeMembers.map(member =>
          axios.post('/api/evaluations', {
            evaluatee_id: member.id,
            phase: parseInt(phase),
            class_id: classId ? parseInt(classId) : undefined,
            ...evaluations[member.id]
          })
        );
        const results = await Promise.all(promises);

        // Update evaluation IDs from response (for image uploads)
        const newEvalIdMap = { ...evaluationIds };
        results.forEach((res, idx) => {
          if (res.data.id) {
            newEvalIdMap[completeMembers[idx].id] = res.data.id;
          }
        });
        setEvaluationIds(newEvalIdMap);

        if (uncompleteMembers.length > 0) {
          const names = uncompleteMembers.map(m => `${m.first_name} ${m.last_name}`).join(', ');
          setMessage({ type: 'info', text: `Saved ${completeMembers.length} of ${targets.length}. Still to complete: ${names}.` });
        } else {
          setMessage({ type: 'success', text: 'Evaluations saved successfully!' });
        }
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to save evaluations' });
    } finally {
      setSaving(false);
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
      <div className="header">
        <h1>{isFinalEvaluation ? 'Final Evaluation' : `Phase ${phase} Evaluation`}</h1>
        <div className="header-right">
          <span>Welcome, {user?.name}</span>
          <button className="theme-toggle" onClick={toggleDarkMode}>
            {darkMode ? 'Light' : 'Dark'}
          </button>
          <button className="btn btn-secondary" onClick={() => navigate('/dashboard')}>
            Back to Dashboard
          </button>
          <button className="btn btn-secondary" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>

      <div className="container">
        {message.text && (
          <div className={`message ${message.type}`}>{message.text}</div>
        )}

        {isReadOnly && masqueradeStudent && (
          <div className="card" style={{ background: darkMode ? '#2a4a6a' : '#fff3cd', borderLeft: '4px solid #f39c12' }}>
            <h2 style={{ marginBottom: '10px' }}>👁️ Viewing as {masqueradeStudent.first_name} {masqueradeStudent.last_name}</h2>
            <p style={{ margin: 0, color: darkMode ? '#e0e0e0' : '#856404' }}>
              This is a read-only view of the student's evaluations. You cannot make changes.
            </p>
          </div>
        )}

        {isPastDue && !masqueradeStudent && (
          <div className="card" style={{ background: darkMode ? '#3a2a2a' : '#f8d7da', borderLeft: '4px solid #dc3545' }}>
            <h2 style={{ marginBottom: '10px' }}>⏰ Evaluations Past Due</h2>
            <p style={{ margin: 0, color: darkMode ? '#e0e0e0' : '#721c24' }}>
              The due date for peer evaluations has passed. You can view your previous submissions but cannot make any changes.
            </p>
          </div>
        )}

        {/* Class Information */}
        {group && group.class && (
          <div className="card">
            <h2>{group.class.name} {group.class.section && `(${group.class.section})`}</h2>
            {group.class.semester && <p style={{ color: darkMode ? '#a0a0a0' : '#666', marginBottom: '5px' }}>{group.class.semester}</p>}
            <p style={{ color: darkMode ? '#a0a0a0' : '#666', marginBottom: '5px' }}>
              {group.class.instructors && group.class.instructors.length > 0 ? (
                <>
                  {group.class.instructors.length === 1 ? 'Instructor: ' : 'Instructors: '}
                  {group.class.instructors.map((instructor, idx) => (
                    <span key={instructor.id}>
                      {instructor.first_name} {instructor.last_name}
                      {idx < group.class.instructors.length - 1 ? ', ' : ''}
                    </span>
                  ))}
                </>
              ) : (
                <>Instructor: {group.class.teacher_name}</>
              )}
            </p>
            {!!group?.class?.show_groups && <p style={{ color: darkMode ? '#a0a0a0' : '#666', margin: 0 }}>
              Group: {group.name}
            </p>}
          </div>
        )}

        <div className="card">
          <h2>Instructions</h2>
          {isFinalEvaluation ? (
            <>
              <p>This is your final evaluation for the entire project.</p>
              <p>Allocate 23 points total across all team members based on their overall contribution, and provide final comments for each member.</p>
            </>
          ) : (
            <>
              <p>Please evaluate each team member {selfIncluded ? '(including yourself) ' : ''}on the following criteria using a 5-point scale.</p>
              <p>Also provide a score out of 100 and any comments for each member.</p>
            </>
          )}
        </div>

        {/* Final Points Allocation - Final Evaluation only */}
        {isFinalEvaluation && group && (
          <div className="card" style={{ borderLeft: '4px solid #3498db' }}>
            <h2>Final Points Allocation</h2>
            <p style={{ marginBottom: '15px' }}>
              Allocate <strong>23 points total</strong> across all team members based on their overall contribution.
              Points can be distributed however you see fit (e.g., 6, 6, 6, 5 or 8, 7, 5, 3).
            </p>
            <table>
              <thead>
                <tr>
                  <th>Team Member</th>
                  <th style={{ width: '120px' }}>Points</th>
                </tr>
              </thead>
              <tbody>
                {targets.map(member => (
                  <tr key={member.id}>
                    <td>
                      {member.last_name}, {member.first_name}
                      {member.id === (masqueradeUserId ? parseInt(masqueradeUserId) : user?.id) && ' (Self)'}
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        max="23"
                        value={finalPoints[member.id] || 0}
                        onChange={(e) => handleFinalPointsChange(member.id, e.target.value)}
                        disabled={isReadOnly}
                        style={{
                          width: '80px',
                          padding: '8px',
                          textAlign: 'center',
                          borderRadius: '4px',
                          border: '1px solid var(--border-color)'
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td style={{ fontWeight: 'bold' }}>Total</td>
                  <td style={{
                    fontWeight: 'bold',
                    color: totalPoints === 23 ? '#27ae60' : '#e74c3c',
                    textAlign: 'center'
                  }}>
                    {totalPoints} / 23
                    {totalPoints === 23 && ' ✓'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {isFinalEvaluation ? (
          /* Final Evaluation - only final comments for each member */
          targets.map(member => (
            <div key={member.id} className="card evaluation-section">
              <div className="member-name">
                {member.last_name}, {member.first_name} {member.id === (masqueradeUserId ? parseInt(masqueradeUserId) : user?.id) && '(Self)'}
              </div>
              <div className="form-group">
                <label>Final Comments (Overall Project)</label>
                <textarea
                  value={finalComments[member.id] || ''}
                  onChange={(e) => handleFinalCommentsChange(member.id, e.target.value)}
                  placeholder={`Enter your final overall comments about ${member.first_name}'s contribution to the entire project...`}
                  disabled={isReadOnly}
                />
                {minCommentWords > 0 && (
                  <div style={{
                    fontSize: '0.85rem',
                    marginTop: '4px',
                    color: countWords(finalComments[member.id]) >= minCommentWords ? '#27ae60' : '#e74c3c'
                  }}>
                    {countWords(finalComments[member.id])} / {minCommentWords} words minimum
                    {countWords(finalComments[member.id]) >= minCommentWords ? ' ✓' : ''}
                  </div>
                )}

                {/* Previous phase comments reference for Final Evaluation */}
                {previousEvaluations[member.id] && previousEvaluations[member.id].length > 0 && (
                  <div style={{ marginTop: '12px' }}>
                    <button
                      type="button"
                      onClick={() => togglePreviousComments(member.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: '4px 0',
                        cursor: 'pointer',
                        color: darkMode ? '#7eb8da' : '#3498db',
                        fontSize: '0.9rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <span style={{
                        transform: expandedPrevious[member.id] ? 'rotate(90deg)' : 'rotate(0deg)',
                        transition: 'transform 0.2s',
                        display: 'inline-block'
                      }}>▶</span>
                      View your phase comments for {member.first_name}
                    </button>

                    {expandedPrevious[member.id] && (
                      <div style={{
                        marginTop: '8px',
                        padding: '12px',
                        background: darkMode ? '#2a2a2a' : '#f8f9fa',
                        borderRadius: '6px',
                        border: `1px solid ${darkMode ? '#444' : '#e0e0e0'}`,
                        fontSize: '0.9rem'
                      }}>
                        <div style={{
                          fontWeight: '500',
                          marginBottom: '10px',
                          color: darkMode ? '#a0a0a0' : '#666'
                        }}>
                          📝 Your Comments from Each Phase
                        </div>
                        {previousEvaluations[member.id].map((prevEval, idx) => (
                          <div key={prevEval.phase} style={{
                            marginBottom: idx < previousEvaluations[member.id].length - 1 ? '12px' : 0,
                            paddingBottom: idx < previousEvaluations[member.id].length - 1 ? '12px' : 0,
                            borderBottom: idx < previousEvaluations[member.id].length - 1
                              ? `1px solid ${darkMode ? '#444' : '#e0e0e0'}`
                              : 'none'
                          }}>
                            <div style={{
                              fontWeight: '500',
                              marginBottom: '4px',
                              color: darkMode ? '#e0e0e0' : '#333'
                            }}>
                              Phase {prevEval.phase}:
                            </div>
                            <div style={{
                              color: darkMode ? '#b0b0b0' : '#555',
                              fontStyle: prevEval.comments ? 'normal' : 'italic',
                              whiteSpace: 'pre-wrap'
                            }}>
                              {prevEval.comments || '(No comments written)'}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        ) : (
          /* Regular Phase Evaluation */
          targets.map(member => (
            <div key={member.id} className="card evaluation-section">
              <div className="member-name">
                {member.last_name}, {member.first_name} {member.id === (masqueradeUserId ? parseInt(masqueradeUserId) : user?.id) && '(Self-Evaluation)'}
              </div>
              {isReadOnly && !evaluationIds[member.id] && (
                <p style={{ fontSize: '0.85rem', margin: '0 0 12px', color: darkMode ? '#a0a0a0' : '#666' }}>
                  No evaluation was submitted.
                </p>
              )}
              {!isReadOnly && !isComplete(evaluations[member.id]) && (
                <p style={{ fontSize: '0.85rem', margin: '0 0 12px', color: darkMode ? '#a0a0a0' : '#666' }}>
                  {evaluationIds[member.id] ? 'Changes here are not saved yet. They are saved' : 'Not submitted yet. It is submitted'}
                  {' '}once every criterion is rated, a score is entered
                  and a comment{minCommentWords > 1 ? ` of at least ${minCommentWords} words` : ''} is written.
                  {!evaluationIds[member.id] && ' Until then your comment is kept as a draft and your ratings are not saved.'}
                </p>
              )}

              {CRITERIA.map(criterion => (
                <div key={criterion.key} className="criteria-item">
                  <div className="criteria-label">
                    {criterion.label}
                    <span className="criteria-description">
                      - {criterion.description}
                    </span>
                  </div>
                  <div className="likert-scale">
                    {LIKERT_OPTIONS.map(option => (
                      <label key={option.value} className="likert-option">
                        <input
                          type="radio"
                          name={`${member.id}-${criterion.key}`}
                          value={option.value}
                          checked={evaluations[member.id]?.[criterion.key] === option.value}
                          onChange={(e) => handleCriteriaChange(member.id, criterion.key, e.target.value)}
                          disabled={isReadOnly}
                        />
                        <span>{option.value}</span>
                      </label>
                    ))}
                  </div>
                  <div className="likert-labels">
                    <span>Strongly Disagree</span>
                    <span>Strongly Agree</span>
                  </div>
                </div>
              ))}

              <div className="form-group">
                <label>Score (0-100)</label>
                <div className="score-input">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={evaluations[member.id]?.score ?? ''}
                    onChange={(e) => handleScoreChange(member.id, e.target.value)}
                    disabled={isReadOnly}
                  />
                  <span>/ 100</span>
                </div>
              </div>

              <div className="form-group">
                <label>Comments for Phase {phase}</label>
                <textarea
                  value={evaluations[member.id]?.comments || ''}
                  onChange={(e) => handleCommentsChange(member.id, e.target.value)}
                  placeholder={`Enter your comments about ${member.first_name}'s performance in Phase ${phase}...`}
                  disabled={isReadOnly}
                />
                {minCommentWords > 0 && (
                  <div style={{
                    fontSize: '0.85rem',
                    marginTop: '4px',
                    color: countWords(evaluations[member.id]?.comments) >= minCommentWords ? '#27ae60' : '#e74c3c'
                  }}>
                    {countWords(evaluations[member.id]?.comments)} / {minCommentWords} words minimum
                    {countWords(evaluations[member.id]?.comments) >= minCommentWords ? ' ✓' : ''}
                  </div>
                )}

                {/* Image upload section */}
                {imageUploadsEnabled && (
                  <div style={{ marginTop: '16px' }}>
                    <label style={{ fontWeight: '500', display: 'block', marginBottom: '8px' }}>
                      Attach Images (optional)
                    </label>
                    {evaluationIds[member.id] ? (
                      <ImageUpload
                        evaluationId={evaluationIds[member.id]}
                        evaluationType="phase"
                        attachments={attachments[member.id] || []}
                        onAttachmentsChange={(newAttachments) => {
                          setAttachments(prev => ({
                            ...prev,
                            [member.id]: newAttachments
                          }));
                        }}
                        disabled={isReadOnly}
                      />
                    ) : (
                      <div style={{
                        padding: '12px',
                        background: darkMode ? '#2a2a2a' : '#f8f9fa',
                        borderRadius: '6px',
                        color: darkMode ? '#a0a0a0' : '#666',
                        fontSize: '0.9rem'
                      }}>
                        Save your evaluation first to enable image uploads
                      </div>
                    )}
                  </div>
                )}

                {/* Previous phase comments reference */}
                {previousEvaluations[member.id] && previousEvaluations[member.id].length > 0 && (
                  <div style={{ marginTop: '12px' }}>
                    <button
                      type="button"
                      onClick={() => togglePreviousComments(member.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: '4px 0',
                        cursor: 'pointer',
                        color: darkMode ? '#7eb8da' : '#3498db',
                        fontSize: '0.9rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <span style={{
                        transform: expandedPrevious[member.id] ? 'rotate(90deg)' : 'rotate(0deg)',
                        transition: 'transform 0.2s',
                        display: 'inline-block'
                      }}>▶</span>
                      View your previous comments for {member.first_name}
                    </button>

                    {expandedPrevious[member.id] && (
                      <div style={{
                        marginTop: '8px',
                        padding: '12px',
                        background: darkMode ? '#2a2a2a' : '#f8f9fa',
                        borderRadius: '6px',
                        border: `1px solid ${darkMode ? '#444' : '#e0e0e0'}`,
                        fontSize: '0.9rem'
                      }}>
                        <div style={{
                          fontWeight: '500',
                          marginBottom: '10px',
                          color: darkMode ? '#a0a0a0' : '#666'
                        }}>
                          📝 Your Previous Comments
                        </div>
                        {previousEvaluations[member.id].map((prevEval, idx) => (
                          <div key={prevEval.phase} style={{
                            marginBottom: idx < previousEvaluations[member.id].length - 1 ? '12px' : 0,
                            paddingBottom: idx < previousEvaluations[member.id].length - 1 ? '12px' : 0,
                            borderBottom: idx < previousEvaluations[member.id].length - 1
                              ? `1px solid ${darkMode ? '#444' : '#e0e0e0'}`
                              : 'none'
                          }}>
                            <div style={{
                              fontWeight: '500',
                              marginBottom: '4px',
                              color: darkMode ? '#e0e0e0' : '#333'
                            }}>
                              Phase {prevEval.phase}:
                            </div>
                            <div style={{
                              color: darkMode ? '#b0b0b0' : '#555',
                              fontStyle: prevEval.comments ? 'normal' : 'italic',
                              whiteSpace: 'pre-wrap'
                            }}>
                              {prevEval.comments || '(No comments written)'}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {!isReadOnly && (
          <div style={{ textAlign: 'center', marginBottom: '40px' }}>
            {autoSaveStatus && (
              <div style={{
                marginBottom: '10px',
                fontSize: '0.9rem',
                color: autoSaveStatus === 'saved' ? '#27ae60' :
                       autoSaveStatus === 'saving' ? '#f39c12' :
                       autoSaveStatus === 'error' ? '#e74c3c' : darkMode ? '#a0a0a0' : '#666'
              }}>
                {autoSaveStatus === 'saving' && '⏳ Auto-saving...'}
                {autoSaveStatus === 'saved' && '✓ Auto-saved'}
                {autoSaveStatus === 'error' && '⚠ Auto-save failed - please save manually'}
              </div>
            )}
            {hasUnsavedChanges && !autoSaveStatus && (
              <div style={{ marginBottom: '10px', fontSize: '0.9rem', color: darkMode ? '#a0a0a0' : '#666' }}>
                Unsaved changes...
              </div>
            )}
            <button
              className="btn btn-success"
              onClick={handleSave}
              disabled={saving}
              style={{ padding: '15px 40px', fontSize: '1.1rem' }}
            >
              {saving ? 'Saving...' : 'Save All Evaluations'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default Evaluation;
