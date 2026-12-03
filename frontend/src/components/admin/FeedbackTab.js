import React, { useState, useEffect } from 'react';
import axios from 'axios';

// Admin view of what instructors have told us about PeerEval.
function FeedbackTab({ darkMode }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState({ type: '', text: '' });

  useEffect(() => {
    axios.get('/api/feedback')
      .then(res => setItems(res.data))
      .catch(err => {
        console.error('Failed to fetch feedback:', err);
        setMessage({ type: 'error', text: 'Failed to load instructor feedback' });
      })
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete this feedback from ${item.user.first_name} ${item.user.last_name}? This cannot be undone.`)) return;
    try {
      await axios.delete(`/api/feedback/${item.id}`);
      setItems(prev => prev.filter(f => f.id !== item.id));
    } catch (err) {
      console.error('Failed to delete feedback:', err);
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to delete feedback' });
    }
  };

  const formatDate = (dateString) => new Date(dateString).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  if (loading) {
    return <div className="admin-section">Loading feedback...</div>;
  }

  const muted = darkMode ? '#839496' : '#666';

  const answer = (label, text, color) => text ? (
    <div style={{ marginTop: '12px' }}>
      <div style={{ fontSize: '0.8rem', fontWeight: 600, color: muted, marginBottom: '4px' }}>{label}</div>
      <div style={{
        borderLeft: `4px solid ${color}`,
        padding: '8px 12px',
        background: darkMode ? '#16293f' : '#fafafa',
        borderRadius: '0 6px 6px 0',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word'
      }}>
        {text}
      </div>
    </div>
  ) : null;

  return (
    <div className="admin-section" style={{ marginTop: '40px' }}>
      <h3>Instructor Feedback</h3>
      <p style={{ marginBottom: '20px', color: darkMode ? '#93a1a1' : '#666' }}>
        What instructors say works for them and what doesn't, sent from the Feedback button in the dashboard header. Newest first.
      </p>

      {message.text && (
        <div className={`message ${message.type}`} style={{ marginBottom: '20px' }}>
          {message.text}
        </div>
      )}

      {items.length === 0 ? (
        <div style={{
          padding: '40px',
          textAlign: 'center',
          background: darkMode ? '#1a3350' : '#f8f9fa',
          borderRadius: '8px',
          border: `1px dashed ${darkMode ? '#2d4a6f' : '#ddd'}`,
          color: darkMode ? '#93a1a1' : '#666'
        }}>
          No feedback yet
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {items.map(item => (
            <div
              key={item.id}
              style={{
                padding: '16px 20px',
                background: darkMode ? '#1a3350' : '#fff',
                borderRadius: '8px',
                border: `1px solid ${darkMode ? '#2d4a6f' : '#e0e0e0'}`,
                boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {item.user.first_name} {item.user.last_name}
                  </div>
                  <div style={{ fontSize: '0.9rem', color: muted }}>
                    <a href={`mailto:${item.user.email}`} style={{ color: 'inherit' }}>{item.user.email}</a>
                    {(item.user.department || item.user.university) && (
                      <span> · {[item.user.department, item.user.university].filter(Boolean).join(' - ')}</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: darkMode ? '#657b83' : '#999', marginTop: '4px' }}>
                    {formatDate(item.created_at)}
                  </div>
                </div>
                <button className="btn btn-danger btn-sm" onClick={() => handleDelete(item)}>
                  Delete
                </button>
              </div>
              {answer('What works', item.works_well, '#27ae60')}
              {answer("What doesn't", item.needs_work, '#f39c12')}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default FeedbackTab;
