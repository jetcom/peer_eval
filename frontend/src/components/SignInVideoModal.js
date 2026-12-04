import React, { useEffect } from 'react';

// The one tutorial anyone can watch: how students and instructors sign in.
// It is a public file (public/tutorials), produced by scripts/tutorial-videos;
// nothing is downloaded until this modal is opened.
const src = (ext) => `${process.env.PUBLIC_URL || ''}/tutorials/signing-in.${ext}`;

function SignInVideoModal({ darkMode, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(0, 0, 0, 0.6)',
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
          padding: '24px',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '860px',
          maxHeight: '94vh',
          overflow: 'auto',
          border: darkMode ? '1px solid #333' : '1px solid #e0e0e0',
          boxShadow: darkMode ? '0 20px 60px rgba(0,0,0,0.5)' : '0 20px 60px rgba(0,0,0,0.15)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h2 style={{ margin: 0 }}>How to sign in</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'inherit' }}
          >
            &times;
          </button>
        </div>
        <video
          controls
          autoPlay
          playsInline
          style={{ width: '100%', aspectRatio: '16 / 9', background: '#000', borderRadius: '8px', display: 'block' }}
        >
          <source src={src('mp4')} type="video/mp4" />
          <track kind="captions" srcLang="en" label="English" src={src('vtt')} />
        </video>
        <p style={{ margin: '12px 0 0', fontSize: '0.9rem', color: darkMode ? '#a0a0a0' : '#666' }}>
          Students sign in with the details their instructor's invitation email gave them. Instructors register first and sign in once approved.
        </p>
      </div>
    </div>
  );
}

export default SignInVideoModal;
