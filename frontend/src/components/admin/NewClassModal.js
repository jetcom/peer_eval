import React from 'react';

// Creates a class from the Teacher Dashboard. Everything beyond these three
// fields (evaluation mode, due dates, rubric) is set afterwards in Class Settings.
function NewClassModal({ darkMode, newClass, setNewClass, onSubmit, onClose }) {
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
        maxWidth: '480px',
        maxHeight: '90vh',
        overflow: 'auto',
        border: darkMode ? '1px solid #333' : '1px solid #e0e0e0',
        boxShadow: darkMode ? '0 20px 60px rgba(0,0,0,0.5)' : '0 20px 60px rgba(0,0,0,0.15)'
      }}>
        <h2 style={{ marginTop: 0, marginBottom: '10px' }}>New Class</h2>
        <p style={{ marginTop: 0, marginBottom: '15px', color: darkMode ? '#a0a0a0' : '#666', fontSize: '0.9rem' }}>
          You can set due dates, the rubric and everything else in Class Settings once it is created.
        </p>
        <form onSubmit={onSubmit}>
          <div className="form-group">
            <label htmlFor="new-class-name">Class Name</label>
            <input
              id="new-class-name"
              type="text"
              value={newClass.name}
              onChange={(e) => setNewClass({ ...newClass, name: e.target.value })}
              required
              autoFocus
              placeholder="e.g., Software Engineering"
            />
          </div>
          <div className="form-group">
            <label htmlFor="new-class-section">Section (optional)</label>
            <input
              id="new-class-section"
              type="text"
              value={newClass.section}
              onChange={(e) => setNewClass({ ...newClass, section: e.target.value })}
              placeholder="e.g., 001"
            />
          </div>
          <div className="form-group">
            <label htmlFor="new-class-semester">Semester (optional)</label>
            <input
              id="new-class-semester"
              type="text"
              value={newClass.semester}
              onChange={(e) => setNewClass({ ...newClass, semester: e.target.value })}
              placeholder="e.g., Fall 2026"
            />
          </div>
          <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
            <button type="submit" className="btn btn-primary">Create Class</button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default NewClassModal;
