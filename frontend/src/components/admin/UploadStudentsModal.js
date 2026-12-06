import React from 'react';

// Step one of adding students from the Teacher Dashboard: choose a CSV file.
// The file is then checked and CsvImportPreviewModal shows what it will do.
function UploadStudentsModal({ darkMode, sendEmails, setSendEmails, uploading, fileInputRef, onFileSelected, onClose }) {
  const muted = darkMode ? '#a0a0a0' : '#666';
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
        <h2 style={{ marginTop: 0, marginBottom: '10px' }}>Upload Students (CSV)</h2>
        <p style={{ marginTop: 0, fontSize: '0.9rem', color: muted }}>
          One row per student, with these columns: <code>university_id, last_name, first_name, email</code>.
          Add a <code>group_name</code> column if your students work in teams, and the groups are created for you.
          A class list exported from your learning management system usually works as it is.
        </p>
        <p style={{ fontSize: '0.85rem', color: darkMode ? '#888' : '#999' }}>
          Lines can start or end with #. A new student's password is their university ID, or generated if there is none.
          Students already in the class are left as they are.
        </p>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '12px 0', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={sendEmails}
            onChange={(e) => setSendEmails(e.target.checked)}
            style={{ width: 'auto' }}
          />
          <span style={{ fontSize: '0.9rem' }}>Send notification emails to uploaded students</span>
        </label>
        <label className="file-upload" style={uploading ? { opacity: 0.6, pointerEvents: 'none' } : {}}>
          <input type="file" accept=".csv" ref={fileInputRef} onChange={onFileSelected} disabled={uploading} />
          <p>{uploading ? 'Reading file...' : 'Click to upload CSV file'}</p>
        </label>
        <p style={{ fontSize: '0.85rem', color: muted }}>
          Nothing is saved yet: you will see what the file contains and confirm it first.
        </p>
        <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={uploading}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export default UploadStudentsModal;
