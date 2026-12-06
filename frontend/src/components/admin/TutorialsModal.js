import React, { useState, useEffect } from 'react';
import axios from 'axios';

// The instructor video tutorials, in watching order. The files live in
// backend/tutorials and are produced by scripts/tutorial-videos/run.sh; the
// ids and titles here match scripts/tutorial-videos/tutorials.js.
export const TUTORIALS = [
  { id: 'getting-started', title: 'Create a class and add your students', blurb: 'From an empty dashboard to a class with a roster and teams' },
  { id: 'class-settings', title: 'Choose what students evaluate, and when', blurb: 'Evaluation mode, due dates, rubric, options and reminders' },
  { id: 'progress', title: 'Track progress and send reminders', blurb: 'Who has finished, who has not, and how to nudge them' },
  { id: 'reports', title: 'Read the results', blurb: 'Scores, comments and exports on the Reports tab' },
  { id: 'student-view', title: 'What your students see', blurb: 'The student dashboard and an evaluation form' },
];

// The files are served only to signed-in instructors. A <video> tag cannot
// send the login token itself, so each file is fetched with it and played
// from memory (they are a few megabytes each).
function useTutorialFiles(id) {
  const [files, setFiles] = useState({ id: null, video: null, captions: null, error: false });

  useEffect(() => {
    let cancelled = false;
    const urls = [];
    const load = (ext) => axios.get(`/api/tutorials/${id}.${ext}`, { responseType: 'blob' }).then(res => {
      const url = URL.createObjectURL(res.data);
      urls.push(url);
      return url;
    });
    // Captions are optional: play the video even if they fail to load
    Promise.all([load('mp4'), load('vtt').catch(() => null)])
      .then(([video, captions]) => { if (!cancelled) setFiles({ id, video, captions, error: false }); })
      .catch(() => { if (!cancelled) setFiles({ id, video: null, captions: null, error: true }); });
    return () => {
      cancelled = true;
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [id]);

  // While the next tutorial loads, the previous one's files are stale
  return files.id === id ? files : { id, video: null, captions: null, error: false };
}

function TutorialsModal({ darkMode, onClose }) {
  const [current, setCurrent] = useState(0);
  const [autoplay, setAutoplay] = useState(false);
  const tutorial = TUTORIALS[current];
  const files = useTutorialFiles(tutorial.id);
  const muted = darkMode ? '#a0a0a0' : '#666';

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const play = (index) => {
    setCurrent(index);
    setAutoplay(true);
  };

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
          padding: '24px',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '1100px',
          maxHeight: '94vh',
          overflow: 'auto',
          border: darkMode ? '1px solid #333' : '1px solid #e0e0e0',
          boxShadow: darkMode ? '0 20px 60px rgba(0,0,0,0.5)' : '0 20px 60px rgba(0,0,0,0.15)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h2 style={{ margin: 0 }}>Video Tutorials</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: darkMode ? '#fff' : '#000' }}
          >
            &times;
          </button>
        </div>

        <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
          <div style={{ flex: '3 1 520px', minWidth: 0 }}>
            {files.video ? (
              <video
                key={tutorial.id}
                controls
                autoPlay={autoplay}
                playsInline
                src={files.video}
                onEnded={() => { if (current < TUTORIALS.length - 1) play(current + 1); }}
                style={{ width: '100%', aspectRatio: '16 / 9', background: '#000', borderRadius: '8px', display: 'block' }}
              >
                {files.captions && <track kind="captions" srcLang="en" label="English" src={files.captions} />}
              </video>
            ) : (
              <div
                role="status"
                style={{
                  width: '100%', aspectRatio: '16 / 9', background: '#000', color: '#ccc', borderRadius: '8px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '20px', boxSizing: 'border-box'
                }}
              >
                {files.error ? 'This video could not be loaded. Please try again in a moment.' : 'Loading video...'}
              </div>
            )}
            <h3 style={{ margin: '12px 0 4px' }}>{current + 1}. {tutorial.title}</h3>
            <p style={{ margin: 0, color: muted, fontSize: '0.9rem' }}>{tutorial.blurb}</p>
          </div>

          <div style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {TUTORIALS.map((t, i) => {
              const active = i === current;
              return (
                <button
                  key={t.id}
                  onClick={() => play(i)}
                  aria-current={active}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    font: 'inherit',
                    color: 'inherit',
                    background: active ? (darkMode ? '#1a3a6e' : '#e8f4fc') : (darkMode ? '#242424' : '#f5f5f5'),
                    border: `1px solid ${active ? '#3498db' : 'transparent'}`
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{i + 1}. {t.title}</div>
                  <div style={{ color: muted, fontSize: '0.8rem', marginTop: '2px' }}>{t.blurb}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default TutorialsModal;
