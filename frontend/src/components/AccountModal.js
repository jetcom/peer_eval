import React, { useState } from 'react';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

const ROLE_LABELS = { admin: 'Administrator', teacher: 'Instructor', student: 'Student' };

// A signed-in user's own account: who they are signed in as, their name
// (instructors and administrators; a student's name comes from the class
// roster) and their password.
function AccountModal({ onClose }) {
  const { user, updateUser } = useAuth();
  const { darkMode } = useTheme();
  const canEditName = user?.role === 'teacher' || user?.role === 'admin';

  const [firstName, setFirstName] = useState(user?.first_name || '');
  const [lastName, setLastName] = useState(user?.last_name || '');
  const [nameStatus, setNameStatus] = useState({ type: '', text: '' });
  const [savingName, setSavingName] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState({ type: '', text: '' });
  const [savingPassword, setSavingPassword] = useState(false);

  const nameChanged = firstName.trim() !== (user?.first_name || '') || lastName.trim() !== (user?.last_name || '');

  const saveName = async (e) => {
    e.preventDefault();
    setNameStatus({ type: '', text: '' });
    setSavingName(true);
    try {
      const res = await axios.put('/api/auth/me', { first_name: firstName.trim(), last_name: lastName.trim() });
      updateUser(res.data);
      setFirstName(res.data.first_name);
      setLastName(res.data.last_name);
      setNameStatus({ type: 'success', text: 'Name saved.' });
    } catch (err) {
      setNameStatus({ type: 'error', text: err.response?.data?.error || 'Failed to save name' });
    } finally {
      setSavingName(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPasswordStatus({ type: '', text: '' });
    if (newPassword !== confirmPassword) {
      setPasswordStatus({ type: 'error', text: 'New passwords do not match' });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordStatus({ type: 'error', text: 'New password must be at least 6 characters' });
      return;
    }
    setSavingPassword(true);
    try {
      await axios.post('/api/auth/change-password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordStatus({ type: 'success', text: 'Password changed.' });
    } catch (err) {
      setPasswordStatus({ type: 'error', text: err.response?.data?.error || 'Failed to change password' });
    } finally {
      setSavingPassword(false);
    }
  };

  const muted = darkMode ? '#a0a0a0' : '#666';
  const divider = `1px solid ${darkMode ? '#333' : '#e0e0e0'}`;
  const status = ({ type, text }) => text && (
    <p className={type === 'error' ? 'error' : 'success'} style={{ margin: '0 0 12px' }}>{text}</p>
  );

  return (
    <div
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
        zIndex: 1000
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{
        background: darkMode ? '#1a1a1a' : '#fff',
        color: darkMode ? '#e0e0e0' : 'inherit',
        padding: '30px',
        borderRadius: '12px',
        width: '90%',
        maxWidth: '440px',
        maxHeight: '90vh',
        overflowY: 'auto',
        border: darkMode ? '1px solid #333' : '1px solid #e0e0e0',
        boxShadow: darkMode ? '0 20px 60px rgba(0,0,0,0.5)' : '0 20px 60px rgba(0,0,0,0.15)'
      }}>
        <h2 style={{ marginTop: 0, marginBottom: '6px' }}>Your Account</h2>
        <p style={{ marginTop: 0, marginBottom: '20px', color: muted, fontSize: '0.9rem' }}>
          Signed in as <strong>{user?.email}</strong> ({ROLE_LABELS[user?.role] || user?.role})
        </p>

        {canEditName && (
          <form onSubmit={saveName} style={{ paddingBottom: '20px', marginBottom: '20px', borderBottom: divider }}>
            <h3 style={{ marginTop: 0, marginBottom: '12px', fontSize: '1rem' }}>Name</h3>
            <div style={{ display: 'flex', gap: '12px' }}>
              <div className="form-group" style={{ flex: 1, marginBottom: '12px' }}>
                <label>First Name</label>
                <input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
              </div>
              <div className="form-group" style={{ flex: 1, marginBottom: '12px' }}>
                <label>Last Name</label>
                <input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} required />
              </div>
            </div>
            {status(nameStatus)}
            <button type="submit" className="btn btn-primary" disabled={savingName || !nameChanged}>
              {savingName ? 'Saving...' : 'Save Name'}
            </button>
          </form>
        )}

        <form onSubmit={changePassword}>
          <h3 style={{ marginTop: 0, marginBottom: '12px', fontSize: '1rem' }}>Change Password</h3>
          <div className="form-group" style={{ marginBottom: '12px' }}>
            <label>Current Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="form-group" style={{ marginBottom: '12px' }}>
            <label>New Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="At least 6 characters"
              required
            />
          </div>
          <div className="form-group" style={{ marginBottom: '12px' }}>
            <label>Confirm New Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
          </div>
          {status(passwordStatus)}
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between' }}>
            <button type="submit" className="btn btn-primary" disabled={savingPassword}>
              {savingPassword ? 'Changing...' : 'Change Password'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Close
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default AccountModal;
