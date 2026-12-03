import React, { useState } from 'react';
import axios from 'axios';

const MAX_LEN = 5000;

// Lets an instructor tell us what works for them in PeerEval and what doesn't.
function FeedbackModal({ darkMode, onClose }) {
  const [worksWell, setWorksWell] = useState('');
  const [needsWork, setNeedsWork] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const muted = darkMode ? '#a0a0a0' : '#666';
  const empty = !worksWell.trim() && !needsWork.trim();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (empty) return;
    setError('');
    setSubmitting(true);
    try {
      await axios.post('/api/feedback', { works_well: worksWell, needs_work: needsWork });
      setSent(true);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not send your feedback. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0, 0, 0, 0.5)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000
    }}>
      <div style={{
        background: darkMode ? '#1a1a1a' : '#fff',
        padding: '30px',
        borderRadius: '12px',
        width: '100%',
        maxWidth: '560px',
        maxHeight: '90vh',
        overflow: 'auto',
        border: darkMode ? '1px solid #333' : '1px solid #e0e0e0',
        boxShadow: darkMode ? '0 20px 60px rgba(0,0,0,0.5)' : '0 20px 60px rgba(0,0,0,0.15)'
      }}>
        {sent ? (
          <>
            <h2 style={{ marginTop: 0, marginBottom: '10px' }}>Thank you</h2>
            <p style={{ marginTop: 0, marginBottom: '20px', color: muted }}>
              Your feedback has been sent. We read all of it, and we may email you if we have a question.
            </p>
            <button type="button" className="btn btn-primary" onClick={onClose}>Close</button>
          </>
        ) : (
          <>
            <h2 style={{ marginTop: 0, marginBottom: '10px' }}>Send Feedback</h2>
            <p style={{ marginTop: 0, marginBottom: '15px', color: muted, fontSize: '0.9rem' }}>
              Tell us how PeerEval is going for you and your classes. Fill in either box or both.
              Your students do not see this.
            </p>

            <form onSubmit={handleSubmit}>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label htmlFor="feedback-works-well">What works well for you?</label>
                <textarea
                  id="feedback-works-well"
                  rows={4}
                  maxLength={MAX_LEN}
                  value={worksWell}
                  onChange={(e) => setWorksWell(e.target.value)}
                  placeholder="Anything you rely on or would not want changed"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  autoFocus
                />
              </div>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label htmlFor="feedback-needs-work">What doesn't work, or what is missing?</label>
                <textarea
                  id="feedback-needs-work"
                  rows={4}
                  maxLength={MAX_LEN}
                  value={needsWork}
                  onChange={(e) => setNeedsWork(e.target.value)}
                  placeholder="Anything confusing, slow, broken, or that you wish it did"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>

              {error && <p className="error" style={{ marginBottom: '12px' }}>{error}</p>}

              <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
                <button type="submit" className="btn btn-primary" disabled={submitting || empty}>
                  {submitting ? 'Sending...' : 'Send Feedback'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
                  Cancel
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

export default FeedbackModal;
