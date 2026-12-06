// Records the instructor tutorial videos into $WORK/out: <id>.mp4 and
// <id>.vtt (captions). Run through run.sh, which stands up the
// demo app this drives.
//
// A tutorial (see tutorials.js) is a list of steps. Each step has a line of
// narration and, optionally, something to do on screen while it is spoken.
// The narration is synthesized first so its length is known; the browser is
// then recorded while each step runs and is held until its line has finished.
// ffmpeg lays the spoken lines onto the recording at the moments they started.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const puppeteer = require('puppeteer-core');
const tutorials = require('./tutorials');

const WORK = process.env.WORK;
const OUT = path.join(WORK, 'out');
const TMP = path.join(WORK, 'rec');
const tokens = require(path.join(WORK, 'tokens.json'));
const BASE = 'http://localhost:3000';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// The narrator. A Kokoro voice name (af_heart, af_bella, am_michael, ...: see
// VOICES.md in the model's repository) is spoken by tts-kokoro.py, whose
// output may be used commercially. Anything else is taken as a macOS voice
// for `say`, which Apple licenses for personal, non-commercial use only.
const VOICE = process.env.VOICE || 'am_michael';
const KOKORO = /^[a-z]{2}_[a-z]+$/.test(VOICE);
const RATE = process.env.RATE || '175'; // words per minute, macOS voices only
const WIDTH = 1280, HEIGHT = 720;
const GAP = 450; // silence after each line, ms

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts }).toString();
// The macOS speech synthesizer occasionally hangs; give it a time limit and a few tries
function speak(text, file) {
  for (let attempt = 1; ; attempt++) {
    try { return run('say', ['-v', VOICE, '-r', RATE, '-o', file, text], { timeout: 60000 }); }
    catch (e) { if (attempt === 3) throw new Error(`say failed for: ${text}\n${e.message}`); }
  }
}

// Runs in the page before any app code: a pointer that can be seen in the
// recording (headless Chrome draws none), a click ripple, and a title card.
function installOverlay() {
  if (window.__tour) return;
  const start = () => {
    const style = document.createElement('style');
    style.textContent = `
      #__tour_cursor { position: fixed; left: 0; top: 0; width: 26px; height: 26px; z-index: 2147483647; pointer-events: none;
        transition: transform .7s cubic-bezier(.3,.1,.2,1); filter: drop-shadow(0 2px 3px rgba(0,0,0,.45)); }
      #__tour_ripple { position: fixed; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; z-index: 2147483646;
        pointer-events: none; background: rgba(52,152,219,.45); opacity: 0; }
      #__tour_ripple.go { animation: __tour_ripple .5s ease-out; }
      @keyframes __tour_ripple { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.5); opacity: 0; } }
      #__tour_title { position: fixed; inset: 0; z-index: 2147483645; display: flex; flex-direction: column; align-items: center;
        justify-content: center; text-align: center; background: #2c3e50; color: #fff; font-family: Inter, -apple-system, 'Segoe UI', sans-serif;
        transition: opacity .6s; }
      #__tour_title .k { font-size: 20px; letter-spacing: .12em; text-transform: uppercase; opacity: .7; margin-bottom: 18px; }
      #__tour_title .t { font-size: 54px; font-weight: 700; max-width: 1000px; line-height: 1.15; }
      #__tour_title .s { font-size: 24px; opacity: .8; margin-top: 22px; max-width: 900px; }
      html { scroll-behavior: smooth; }
    `;
    document.documentElement.appendChild(style);
    const cursor = document.createElement('div');
    cursor.id = '__tour_cursor';
    cursor.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 11-6.5 1.2L16 21l-2.8 1.3-3.4-6.9L5 20z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    const ripple = document.createElement('div');
    ripple.id = '__tour_ripple';
    document.documentElement.append(ripple, cursor);
    const saved = JSON.parse(sessionStorage.getItem('__tour_pos') || 'null') || { x: 640, y: 420 };
    const place = (x, y) => { cursor.style.transform = `translate(${x - 4}px, ${y - 2}px)`; sessionStorage.setItem('__tour_pos', JSON.stringify({ x, y })); };
    place(saved.x, saved.y);
    window.__tour = {
      move: place,
      ripple(x, y) { ripple.style.left = x + 'px'; ripple.style.top = y + 'px'; ripple.classList.remove('go'); void ripple.offsetWidth; ripple.classList.add('go'); },
      title(kicker, title, sub) {
        let el = document.getElementById('__tour_title');
        if (!title) { if (el) { el.style.opacity = 0; setTimeout(() => el.remove(), 650); } return; }
        if (!el) { el = document.createElement('div'); el.id = '__tour_title'; document.documentElement.appendChild(el); }
        el.innerHTML = `<div class="k"></div><div class="t"></div><div class="s"></div>`;
        el.querySelector('.k').textContent = kicker; el.querySelector('.t').textContent = title; el.querySelector('.s').textContent = sub || '';
      },
    };
    if (sessionStorage.getItem('__tour_title')) window.__tour.title(...JSON.parse(sessionStorage.getItem('__tour_title')));
  };
  if (document.documentElement) start(); else document.addEventListener('readystatechange', start, { once: true });
}

// Finds one visible element. `target` is a CSS selector, or { text, in } for
// the element whose text is (or with startsWith: true, begins with) `text`
// among those matching the selector `in`; `within` narrows the search to the
// smallest element containing that text (a table row, a card...). { option }
// finds the <select> that offers an option beginning with that text.
function locate(target) {
  const t = typeof target === 'string' ? { css: target } : target;
  const visible = (e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed';
  let root = document;
  if (t.within) {
    // The smallest such element, so a row wins over the card that holds the table
    root = [...document.querySelectorAll(t.withinSel || 'tr, .card, .form-group, label, li')].filter(visible)
      .filter(e => e.textContent.includes(t.within)).sort((a, b) => a.textContent.length - b.textContent.length)[0];
    if (!root) return null;
  }
  if (t.option) return [...root.querySelectorAll('select')].filter(visible).filter(s => [...s.options].some(o => o.textContent.trim().startsWith(t.option)))[t.nth || 0] || null;
  if (t.css) return [...root.querySelectorAll(t.css)].filter(visible)[t.nth || 0] || null;
  // leaf: true keeps only elements with no child elements, i.e. the one that holds the text itself
  const els = [...root.querySelectorAll(t.in || 'button, a')].filter(visible).filter(e => !t.leaf || e.children.length === 0);
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  return els.filter(e => t.startsWith ? norm(e.textContent).startsWith(t.text) : norm(e.textContent) === t.text)[t.nth || 0] || null;
}

async function makeScreen(page) {
  const find = async (target, timeout = 15000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const handle = await page.evaluateHandle(locate, target);
      const el = handle.asElement();
      if (el) return el;
      if (Date.now() > end) throw new Error('not found: ' + JSON.stringify(target));
      await wait(200);
    }
  };
  // Scrolls so the element sits comfortably in view, then glides the pointer to it
  const point = async (target, { block = 'center' } = {}) => {
    const el = await find(target);
    await el.evaluate((e, block) => {
      const r = e.getBoundingClientRect();
      if (r.top < 90 || r.bottom > window.innerHeight - 90) e.scrollIntoView({ block, behavior: 'smooth' });
    }, block);
    await wait(650);
    const box = await el.boundingBox();
    const x = box.x + Math.min(box.width / 2, 160), y = box.y + box.height / 2;
    await page.evaluate((x, y) => window.__tour.move(x, y), x, y);
    await page.mouse.move(x, y, { steps: 8 });
    await wait(750);
    return { el, x, y };
  };
  const s = {
    page, tokens, wait, find, point,
    async go(p) { await page.goto(BASE + p, { waitUntil: 'networkidle0' }); await wait(500); },
    async click(target, opts) {
      const { x, y } = await point(target, opts);
      await page.evaluate((x, y) => window.__tour.ripple(x, y), x, y);
      await wait(150);
      await page.mouse.click(x, y);
      await wait(900);
    },
    async type(target, text) {
      const { x, y } = await point(target);
      await page.mouse.click(x, y);
      await page.keyboard.type(text, { delay: 55 });
      await wait(350);
    },
    // Clicks something that opens a file picker and chooses `file` in it
    async upload(target, file) {
      const { x, y } = await point(target);
      await page.evaluate((x, y) => window.__tour.ripple(x, y), x, y);
      const [chooser] = await Promise.all([page.waitForFileChooser(), page.mouse.click(x, y)]);
      await chooser.accept([file]);
      await wait(1200);
    },
    async select(target, label) {
      const { el } = await point(target);
      await el.evaluate((sel, label) => {
        const opt = [...sel.options].find(o => o.textContent.trim().startsWith(label));
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, opt.value);
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }, label);
      await wait(900);
    },
    // Scrolls the page so the element's top lands `offset` px below the top of the window
    async scrollTo(target, offset = 90) {
      const el = await find(target);
      await el.evaluate((e, offset) => window.scrollTo({ top: e.getBoundingClientRect().top + window.scrollY - offset, behavior: 'smooth' }), offset);
      await wait(900);
    },
    async scrollBy(dy) { await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'smooth' }), dy); await wait(900); },
    async title(kicker, title, sub) {
      await page.evaluate((a) => {
        if (a[1]) sessionStorage.setItem('__tour_title', JSON.stringify(a)); else sessionStorage.removeItem('__tour_title');
        window.__tour.title(...a);
      }, [kicker, title, sub]);
      await wait(title ? 100 : 700);
    },
  };
  return s;
}

const stamp = (ms) => {
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = (ms % 60000) / 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.toFixed(3).padStart(6, '0')}`;
};

async function record(tut) {
  const dir = path.join(TMP, tut.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  // 1. Narration, one audio file per step
  const lines = tut.steps.map((step, i) => ({ text: step.speak || step.say, file: path.join(dir, `line-${String(i).padStart(2, '0')}.${KOKORO ? 'wav' : 'aiff'}`) }));
  if (KOKORO) {
    const list = path.join(dir, 'lines.json');
    fs.writeFileSync(list, JSON.stringify(lines));
    run('uv', ['run', '--quiet', '--python', '3.12', '--with', 'kokoro', '--with', 'soundfile', 'python', path.join(__dirname, 'tts-kokoro.py'), VOICE, list], { timeout: 600000 });
  } else {
    lines.forEach((line) => speak(line.text, line.file));
  }
  const steps = tut.steps.map((step, i) => {
    const file = lines[i].file;
    const ms = Math.round(parseFloat(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])) * 1000);
    return { ...step, file, ms };
  });

  // 2. Screen recording
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--hide-scrollbars', `--window-size=${WIDTH},${HEIGHT}`] });
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
  await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  // who: null starts signed out (for the sign-in video)
  const who = tut.who === undefined ? 'teacher' : tut.who;
  await page.evaluate((t) => { if (t) localStorage.setItem('token', t); localStorage.setItem('darkMode', 'false'); }, who ? tokens[who] : null);
  await page.evaluateOnNewDocument(installOverlay);
  if (process.env.DEBUG) {
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log('   [nav]', f.url()); });
    page.on('pageerror', (e) => console.log('   [pageerror]', e.message));
    page.on('response', (r) => { if (r.status() >= 400) console.log('   [http]', r.status(), r.url()); });
  }
  const s = await makeScreen(page);
  await s.go(tut.start || '/teacher');
  if (tut.setup) await tut.setup(s);
  await s.title(tut.kicker || 'PeerEval for instructors', tut.title, tut.subtitle);
  await wait(400);

  const webm = path.join(dir, 'screen.webm');
  const recorder = await page.screencast({ path: webm });
  const t0 = Date.now();
  let stalled = false;
  await wait(700);
  for (const [i, step] of steps.entries()) {
    step.at = Date.now() - t0;
    console.log(`   ${stamp(step.at)}  ${step.say.slice(0, 70)}`);
    if (i === 1) await s.title(); // the title card stays up for the first line
    if (step.do) {
      await wait(step.lead ?? 300);
      try { await step.do(s); } catch (e) {
        // Best effort: the page may be the thing that failed
        await page.screenshot({ path: path.join(OUT, `${tut.id}-failed.png`) }).catch(() => {});
        await browser.close().catch(() => {});
        throw e;
      }
    }
    const left = step.at + step.ms + GAP - (Date.now() - t0);
    if (left > 0) {
      const before = Date.now();
      await wait(left);
      // A timer that fires seconds late means the machine slept or stalled,
      // and the recording has a frozen stretch in it
      if (Date.now() - before - left > 2000) stalled = true;
    }
  }
  await wait(900);
  const total = Date.now() - t0;
  await recorder.stop();
  await browser.close();
  if (stalled) throw new Error('the recording stalled part-way (did the computer sleep?)');

  // 3. Lay the narration over the recording
  // Public tutorials go in their own folder; run.sh sends the two to different places
  const outDir = tut.public ? path.join(OUT, 'public') : OUT;
  fs.mkdirSync(outDir, { recursive: true });
  const mp4 = path.join(outDir, `${tut.id}.mp4`);
  const filters = steps.map((st, i) => `[${i + 1}:a]adelay=${st.at}:all=1[a${i}]`);
  filters.push(`${steps.map((_, i) => `[a${i}]`).join('')}amix=inputs=${steps.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100,apad[aout]`);
  run('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, ...steps.flatMap(st => ['-i', st.file]),
    '-filter_complex', filters.join(';'), '-map', '0:v', '-map', '[aout]',
    '-t', (total / 1000).toFixed(2), '-r', '30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '96k', '-ac', '1', '-movflags', '+faststart', mp4]);

  // 4. Captions
  const vtt = ['WEBVTT', ''];
  steps.forEach((st) => vtt.push(`${stamp(st.at)} --> ${stamp(st.at + st.ms)}`, st.say, ''));
  fs.writeFileSync(path.join(outDir, `${tut.id}.vtt`), vtt.join('\n'));

  const size = (fs.statSync(mp4).size / 1048576).toFixed(1);
  console.log(`   ${tut.id}.mp4  ${Math.round(total / 1000)}s  ${size} MB`);
  return { id: tut.id, title: tut.title, subtitle: tut.subtitle, seconds: Math.round(total / 1000) };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2);
  for (const tut of tutorials) {
    if (only.length && !only.includes(tut.id)) continue;
    console.log(`== ${tut.id}: ${tut.title}`);
    // A tutorial that changes data cleans up after itself in setup, so a
    // failed take (a stall, a crashed page) can simply be taken again
    for (let take = 1; ; take++) {
      try { await record(tut); break; } catch (e) {
        if (take === 3) throw e;
        console.log(`   take ${take} failed (${e.message.split('\n')[0]}); trying again`);
      }
    }
  }
})().catch(e => { console.error(e); process.exit(1); });
