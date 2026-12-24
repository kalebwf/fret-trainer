import { audio } from '../audio/input';
import { playClick } from '../audio/click';
import { NoteDetector } from '../audio/detector';
import { assessMic } from '../audio/miccheck';
import { PitchTracker } from '../audio/pitch';
import { DEFAULT_PRACTICE, barAt, barCount, type PracticeOptions } from '../game/practice';
import { PlaySession, type SessionResults } from '../game/session';
import { EXERCISES, LEVELS } from '../song/exercises';
import { easyVersion } from '../song/easy';
import type { ImportCandidate } from '../song/import-midi';
import { STRING_NAMES, noteName, type Song } from '../song/model';
import {
  deleteSong,
  listScores,
  listSongs,
  loadSettings,
  putSong,
  recordScore,
  saveSettings,
  type BestScore,
  type Settings,
} from '../storage';

const app = document.getElementById('app')!;
let settings: Settings = loadSettings();
let cleanup: (() => void) | null = null;
const practiceBySong = new Map<string, PracticeOptions>();

if (new URLSearchParams(location.search).has('demo')) settings.demo = true;

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function mount(html: string, cls = 'screen'): HTMLElement {
  cleanup?.();
  cleanup = null;
  app.innerHTML = `<div class="${cls}">${html}</div>`;
  window.scrollTo(0, 0);
  return app.firstElementChild as HTMLElement;
}

function on(root: HTMLElement, sel: string, ev: string, fn: (e: Event, el: HTMLElement) => void) {
  root.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener(ev, (e) => fn(e, el)));
}

function header(title: string, back?: () => void) {
  return `<header class="bar">${back ? '<button class="back" data-back aria-label="Back">‹</button>' : ''}<h1>${esc(title)}</h1></header>`;
}

function bindBack(root: HTMLElement, back: () => void) {
  on(root, '[data-back]', 'click', back);
}

function toggle(name: string, checked: boolean) {
  return `<label class="switch"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}><span></span></label>`;
}

function persist() {
  saveSettings(settings);
}

function micErrorText(err: unknown): string {
  const e = err as { name?: string; message?: string };
  if (!window.isSecureContext) return 'The microphone only works on a secure (https) page.';
  if (e?.name === 'NotAllowedError')
    return 'Microphone access was blocked. On iPhone/iPad: Settings › Safari › Microphone › Allow, then reload this page.';
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError')
    return 'No audio input found. Plug in your interface (or pick another input in Settings).';
  return `Couldn't start audio: ${e?.message ?? String(err)}`;
}

/** Start the mic (must run inside a tap). Returns an error message or null. */
async function ensureInput(): Promise<string | null> {
  try {
    if (settings.demo) await audio.init();
    else await audio.ensureMic(settings.deviceId || undefined);
    return null;
  } catch (err) {
    return micErrorText(err);
  }
}

// ---------------------------------------------------------------- Home

export function showHome() {
  const input = settings.demo
    ? 'Demo mode is on: the app plays the notes itself.'
    : audio.micActive
      ? `Listening on: ${esc(audio.deviceLabel || 'microphone')}`
      : 'The microphone starts when you play or tune.';
  const root = mount(
    `<div class="home">
      <p class="logo">Fret<span>Trainer</span></p>
      <p class="tagline">Play along on your real guitar. It listens and scores every note.</p>
      ${window.isSecureContext ? '' : '<div class="notice error">This page isn\'t secure (https), so the microphone can\'t be used. Open it through the https address.</div>'}
      <div class="menu">
        <button class="primary big" data-go="songs">Play</button>
        <button class="big" data-go="tuner">Tuner</button>
        <button class="big" data-go="import">Import a song</button>
        <button class="big" data-go="settings">Settings</button>
      </div>
      <p class="status">${input}</p>
      <div class="notice">Put your phone about 30 cm (1 ft) from the amp and use a clean tone. Heavy distortion, reverb and delay make notes harder to recognise. First time here? Run <b>Settings › Mic check</b>.</div>
    </div>`,
  );
  on(root, '[data-go]', 'click', (_, el) => {
    const go = el.dataset.go;
    if (go === 'songs') showSongs();
    if (go === 'tuner') showTuner();
    if (go === 'import') showImport();
    if (go === 'settings') showSettings();
  });
}

// ---------------------------------------------------------------- Song list

export async function showSongs() {
  const [mine, scores] = await Promise.all([listSongs().catch(() => [] as Song[]), listScores().catch(() => [] as BestScore[])]);
  const best = new Map(scores.map((s) => [s.songId, s]));
  const item = (s: Song, removable: boolean) => {
    const b = best.get(s.id);
    const dots = s.difficulty ? `<span class="dots">${'●'.repeat(s.difficulty)}${'○'.repeat(5 - s.difficulty)}</span>` : '';
    const tag = s.source === 'exercise' ? '' : `<span class="tag">${s.source === 'gp' ? 'Guitar Pro' : 'MIDI'}</span>`;
    return `<div style="display:flex;gap:6px;align-items:stretch">
      <button class="song" data-song="${s.id}">
        <div class="main"><div class="title">${esc(s.title)}${tag}</div>
        <div class="desc">${s.description ? esc(s.description) : `${s.notes.length} notes · ${s.bpm} bpm`}</div>${dots}</div>
        <div class="best">${b ? `<b>${Math.round(b.accuracy * 100)}%</b>${b.score.toLocaleString()}` : ''}</div>
      </button>
      ${removable ? `<button class="ghost" data-del="${s.id}" aria-label="Delete">✕</button>` : ''}
    </div>`;
  };
  const all = [...EXERCISES, ...mine];
  const html = `${header('Songs', showHome)}
    ${LEVELS.map(
      (l) => `<h2>${esc(l.name)}</h2><p class="muted level-hint">${esc(l.hint)}</p>
    <div class="list">${l.songs.map((s) => item(s, false)).join('')}</div>`,
    ).join('')}
    <h2>Your songs</h2>
    <div class="list">${mine.length ? mine.map((s) => item(s, true)).join('') : '<p class="muted">Nothing imported yet. <a href="#" data-import style="color:var(--accent)">Import a MIDI or Guitar Pro file</a>.</p>'}</div>`;
  const r = mount(html);
  bindBack(r, showHome);
  on(r, '[data-song]', 'click', (_, el) => {
    const s = all.find((x) => x.id === el.dataset.song);
    if (s) showSetup(s);
  });
  on(r, '[data-del]', 'click', async (_, el) => {
    const s = mine.find((x) => x.id === el.dataset.del);
    if (s && confirm(`Delete "${s.title}"?`)) {
      await deleteSong(s.id);
      showSongs();
    }
  });
  on(r, '[data-import]', 'click', (e) => {
    e.preventDefault();
    showImport();
  });
}

// ---------------------------------------------------------------- Practice setup

function showSetup(song: Song) {
  const p = { ...(practiceBySong.get(song.id) ?? DEFAULT_PRACTICE) };
  const bars = barCount(song);
  const length = Math.round(song.duration);
  const sectionOpts = song.sections
    .map((s, i) => {
      const a = barAt(song, s.time);
      const next = song.sections[i + 1];
      const b = next ? Math.max(a, barAt(song, next.time - 0.01)) : bars;
      return `<option value="${a}-${b}">${esc(s.name)} (bars ${a}–${b})</option>`;
    })
    .join('');
  const easy = easyVersion(song);
  const root = mount(`${header(song.title, showSongs)}
    <div class="card">
      <p class="muted" style="margin:0 0 6px">${song.notes.length} notes · ${song.bpm} bpm · ${Math.floor(length / 60)}:${String(length % 60).padStart(2, '0')} · ${bars} bars${
        song.tuning.length !== 6 || song.tuning.join() !== '40,45,50,55,59,64'
          ? ` · tuning ${[...song.tuning].map((m) => noteName(m, false)).join(' ')}`
          : ''
      }</p>
      ${song.description ? `<p style="margin:0">${esc(song.description)}</p>` : ''}
    </div>
    <h2>Practice</h2>
    <div class="card">
      <div class="row"><span class="label">Speed<small>Slow it down while learning</small></span>
        <input type="range" name="speed" min="40" max="100" step="5" value="${Math.round(p.speed * 100)}"><output name="speedOut">${Math.round(p.speed * 100)}%</output></div>
      ${easy ? `<div class="row"><span class="label">Easy mode<small>Only the notes on the beat, so nothing faster than quarter notes (${easy.notes.length} of ${song.notes.length} notes)</small></span>${toggle('easy', !!p.easy)}</div>` : ''}
      <div class="row"><span class="label">Wait for me<small>The notes stop at the line until you play the right one</small></span>${toggle('wait', p.waitMode)}</div>
      <div class="row"><span class="label">Loop a part<small>Repeat some bars over and over</small></span>${toggle('loop', !!p.loopBars)}</div>
      <div class="row" data-loop-row style="${p.loopBars ? '' : 'display:none'}">
        <span class="label">Bars</span>
        ${sectionOpts ? `<select name="section"><option value="">Pick a section…</option>${sectionOpts}</select>` : ''}
        <input type="number" name="from" min="1" max="${bars}" value="${p.loopBars?.[0] ?? 1}"> –
        <input type="number" name="to" min="1" max="${bars}" value="${p.loopBars?.[1] ?? Math.min(bars, 2)}">
      </div>
    </div>
    <h2>Sound</h2>
    <div class="card">
      <div class="row"><span class="label">Metronome click</span>${toggle('metronome', settings.metronome)}</div>
      <div class="row"><span class="label">Count-in<small>One bar of clicks before starting</small></span>${toggle('countIn', settings.countIn)}</div>
      <div class="row"><span class="label">Guide tone<small>A quiet beep plays each note. Headphones only, or the mic would hear it as your playing</small></span>${toggle('guideTone', settings.guideTone && settings.headphones)}</div>
      <div class="row"><span class="label">I'm using headphones</span>${toggle('headphones', settings.headphones)}</div>
    </div>
    <div class="notice error" data-err style="display:none"></div>
    <div class="actions"><button class="primary big" data-start>Start</button></div>`);
  bindBack(root, showSongs);

  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const speed = q<HTMLInputElement>('[name=speed]');
  speed.addEventListener('input', () => {
    q<HTMLOutputElement>('[name=speedOut]').value = `${speed.value}%`;
  });
  q<HTMLInputElement>('[name=loop]').addEventListener('change', (e) => {
    q<HTMLElement>('[data-loop-row]').style.display = (e.target as HTMLInputElement).checked ? '' : 'none';
  });
  root.querySelector<HTMLSelectElement>('[name=section]')?.addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    if (!v) return;
    const [a, b] = v.split('-');
    q<HTMLInputElement>('[name=from]').value = a;
    q<HTMLInputElement>('[name=to]').value = b;
  });

  // The guide tone and headphones switches go together.
  const guide = q<HTMLInputElement>('[name=guideTone]');
  const phones = q<HTMLInputElement>('[name=headphones]');
  guide.disabled = !phones.checked;
  phones.addEventListener('change', () => {
    guide.disabled = !phones.checked;
    if (!phones.checked) guide.checked = false;
  });

  q('[data-start]').addEventListener('click', async () => {
    p.speed = Number(speed.value) / 100;
    p.easy = root.querySelector<HTMLInputElement>('[name=easy]')?.checked ?? false;
    p.waitMode = q<HTMLInputElement>('[name=wait]').checked;
    if (q<HTMLInputElement>('[name=loop]').checked) {
      const a = Math.max(1, Math.min(bars, Number(q<HTMLInputElement>('[name=from]').value) || 1));
      const b = Math.max(a, Math.min(bars, Number(q<HTMLInputElement>('[name=to]').value) || a));
      p.loopBars = [a, b];
    } else p.loopBars = null;
    settings.metronome = q<HTMLInputElement>('[name=metronome]').checked;
    settings.countIn = q<HTMLInputElement>('[name=countIn]').checked;
    settings.headphones = q<HTMLInputElement>('[name=headphones]').checked;
    settings.guideTone = q<HTMLInputElement>('[name=guideTone]').checked;
    persist();
    practiceBySong.set(song.id, p);
    const err = await ensureInput();
    if (err) {
      const box = q<HTMLElement>('[data-err]');
      box.textContent = err;
      box.style.display = '';
      return;
    }
    showPlay(song, p);
  });
}

// ---------------------------------------------------------------- Play

const icon = (body: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">${body}</svg>`;
const stroke = 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
  back: icon(`<path ${stroke} d="M15 5l-7 7 7 7"/>`),
  pause: icon('<rect x="6" y="5" width="4.5" height="14" rx="1"/><rect x="13.5" y="5" width="4.5" height="14" rx="1"/>'),
  restart: icon(`<path ${stroke} d="M5 12a7 7 0 1 0 2.3-5.2L5 9M5 4.2V9h4.8"/>`),
  stop: icon('<rect x="5.5" y="5.5" width="13" height="13" rx="2"/>'),
};

function showPlay(song: Song, practice: PracticeOptions) {
  const root = mount(
    `<canvas></canvas><div class="play-btns">
       <button data-p="back" aria-label="Back">${ICONS.back}</button>
       <button data-p="pause" aria-label="Pause">${ICONS.pause}</button>
       <button data-p="restart" aria-label="Restart">${ICONS.restart}</button>
       <button data-p="stop" aria-label="Stop">${ICONS.stop}</button>
     </div>
     <div class="rotate-hint">Turn your device sideways for a wider view</div>`,
    'play',
  );
  const canvas = root.querySelector('canvas')!;
  const played = (practice.easy && easyVersion(song)) || song;
  const session = new PlaySession(played, settings, practice, canvas, (r) => showResults({ ...r, song }));
  (window as unknown as { ft: unknown }).ft = { session, audio };

  const leave = {
    back: () => showSetup(song),
    restart: () => showPlay(song, practice),
    // Results so far, or straight back if nothing has been played yet.
    stop: () => {
      session.stop();
      const r = session.snapshot();
      if (r.total) showResults({ ...r, song });
      else showSetup(song);
    },
    quit: () => showSongs(),
  };

  const overlay = () => {
    if (session.paused) return;
    session.pause();
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `<div class="card"><h2 style="margin:0 0 6px">Paused</h2>
      <button class="primary" data-a="resume">Resume</button>
      <button data-a="restart">Restart</button>
      <button data-a="stop">Stop and see results</button>
      <button data-a="back">Practice options</button>
      <button class="ghost" data-a="quit">Quit</button></div>`;
    root.appendChild(div);
    on(div, '[data-a]', 'click', async (_, el) => {
      const a = el.dataset.a;
      if (a === 'resume') {
        try {
          await session.resume();
        } catch (err) {
          div.querySelector('h2')!.textContent = micErrorText(err);
          return;
        }
      }
      div.remove();
      if (a !== 'resume') leave[a as keyof typeof leave]();
    });
  };
  on(root, '[data-p]', 'click', (_, el) => {
    if (el.dataset.p === 'pause') overlay();
    else leave[el.dataset.p as keyof typeof leave]();
  });
  const onHide = () => {
    if (document.hidden && !session.paused) overlay();
  };
  document.addEventListener('visibilitychange', onHide);
  if (!settings.demo) audio.onInterrupted = overlay;
  cleanup = () => {
    audio.onInterrupted = null;
    session.stop();
    document.removeEventListener('visibilitychange', onHide);
  };
  session.start().catch((err) => {
    session.stop();
    const r = mount(`${header('Couldn\'t start', showSongs)}<div class="notice error">${esc(micErrorText(err))}</div>`);
    bindBack(r, showSongs);
  });
}

// ---------------------------------------------------------------- Results

async function showResults(r: SessionResults) {
  const scored = !r.partial && !r.practice.easy && !r.demo && !r.practice.waitMode && !r.practice.loopBars && r.practice.speed === 1;
  let newBest = false;
  if (scored) newBest = await recordScore({ songId: r.song.id, score: r.score, accuracy: r.accuracy, date: Date.now() }).catch(() => false);
  const pct = Math.round(r.accuracy * 100);
  const grade = pct >= 95 ? 'Superb!' : pct >= 85 ? 'Great' : pct >= 70 ? 'Good' : pct >= 50 ? 'Getting there' : 'Keep practising';
  const timing =
    r.meanDelta === null || r.practice.waitMode
      ? ''
      : Math.abs(r.meanDelta) < 0.015
        ? 'Your timing was right on the beat.'
        : `On average you played <b>${Math.round(Math.abs(r.meanDelta) * 1000 / r.practice.speed)} ms ${r.meanDelta > 0 ? 'late' : 'early'}</b>.${
            Math.abs(r.meanDelta) > 0.04 ? ' If that feels wrong, run latency calibration in Settings.' : ''
          }`;
  const notes = [
    r.demo ? 'Demo mode' : '',
    r.partial ? 'Stopped early' : '',
    r.practice.easy ? 'Easy mode' : '',
    r.practice.waitMode ? 'Wait mode' : '',
    r.practice.loopBars ? `Loop bars ${r.practice.loopBars[0]}–${r.practice.loopBars[1]}` : '',
    r.practice.speed !== 1 ? `${Math.round(r.practice.speed * 100)}% speed` : '',
  ].filter(Boolean);
  const root = mount(`${header('Results')}
    <div class="card results">
      <div class="muted">${esc(r.song.title)}</div>
      <div style="margin:10px 0"><span class="big-num">${pct}%</span> <span style="font-size:20px;font-weight:700">${grade}</span>${newBest ? '<span class="badge">New best!</span>' : ''}</div>
      <div class="muted">Score ${r.score.toLocaleString()} · best streak ${r.maxStreak}${notes.length ? ` · ${notes.join(' · ')}` : ''}</div>
      <div class="grid">
        <div><b style="color:var(--good)">${r.counts.perfect}</b><span>Perfect</span></div>
        <div><b style="color:var(--accent)">${r.counts.good}</b><span>Good</span></div>
        <div><b style="color:var(--bad)">${r.counts.miss}</b><span>Missed</span></div>
        <div><b style="color:var(--warn)">${r.counts.wrong}</b><span>Wrong notes</span></div>
      </div>
      ${timing ? `<p>${timing}</p>` : ''}
      ${!scored && !r.demo ? '<p class="muted" style="font-size:14px">Practice runs (easy mode, slower speed, loop, wait mode or stopped early) don\'t count toward your best score.</p>' : ''}
    </div>
    ${
      r.sections.some((s) => s.accuracy !== null)
        ? `<h2>By section</h2><div class="card bars">${r.sections
            .filter((s) => s.accuracy !== null)
            .map(
              (s) =>
                `<div class="sec"><span>${esc(s.name)}</span><div class="meter"><i style="width:${Math.round(s.accuracy! * 100)}%"></i></div><span>${Math.round(s.accuracy! * 100)}%</span></div>`,
            )
            .join('')}</div>`
        : ''
    }
    <div class="actions"><button class="primary" data-a="again">Play again</button><button data-a="options">Practice options</button></div>
    <div class="actions"><button class="ghost" data-a="list">Back to songs</button></div>`);
  on(root, '[data-a]', 'click', (_, el) => {
    const a = el.dataset.a;
    if (a === 'again') showPlay(r.song, practiceBySong.get(r.song.id) ?? DEFAULT_PRACTICE);
    if (a === 'options') showSetup(r.song);
    if (a === 'list') showSongs();
  });
}

// ---------------------------------------------------------------- Tuner

export function showTuner() {
  const root = mount(`${header('Tuner', showHome)}
    <div class="tuner">
      <div class="notice error" data-err style="display:none"></div>
      <button class="primary big" data-enable style="max-width:360px;display:none">Tap to start listening</button>
      <div class="note" data-note>–</div>
      <div class="cents" data-cents>Play a single string</div>
      <div class="dial"><div class="tick"></div><div class="needle" data-needle></div></div>
      <div class="strings">${STRING_NAMES.map((n, i) => `<div data-s="${i}">${n}<small>${noteName([40, 45, 50, 55, 59, 64][i])}</small></div>`).join('')}</div>
      <p class="muted" style="margin-top:24px">Standard tuning, low to high: E A D G B E.</p>
    </div>`);
  bindBack(root, showHome);
  const q = (s: string) => root.querySelector<HTMLElement>(s)!;
  let tracker: PitchTracker | null = null;
  let recent: number[] = [];
  let lastValid = 0;
  const open = [40, 45, 50, 55, 59, 64];

  const listen = () => {
    tracker = new PitchTracker(audio.sampleRate, { noiseFloor: settings.noiseFloor });
    const unsub = audio.onHop((s, t) => {
      const f = tracker!.push(s, t);
      if (!f.valid) {
        if (performance.now() - lastValid > 1200) {
          recent = [];
          q('[data-note]').innerHTML = '–';
          q('[data-cents]').textContent = 'Play a single string';
          q('[data-needle]').style.left = '50%';
          root.querySelectorAll('.strings div').forEach((d) => d.classList.remove('on', 'ok'));
        }
        return;
      }
      lastValid = performance.now();
      recent.push(f.midi);
      if (recent.length > 5) recent.shift();
      const m = [...recent].sort((a, b) => a - b)[recent.length >> 1];
      const near = Math.round(m);
      const cents = Math.round((m - near) * 100);
      const name = noteName(near, false);
      q('[data-note]').innerHTML = `${name}<sub>${Math.floor(near / 12) - 1}</sub>`;
      q('[data-cents]').textContent = `${cents > 0 ? '+' : ''}${cents} cents · ${f.freq.toFixed(1)} Hz${
        Math.abs(cents) <= 5 ? ' · in tune' : cents < 0 ? ' · tune up ↑' : ' · tune down ↓'
      }`;
      q('[data-needle]').style.left = `${50 + Math.max(-50, Math.min(50, cents))}%`;
      q('[data-needle]').style.background = Math.abs(cents) <= 5 ? 'var(--good)' : '#fff';
      // Highlight the closest open string.
      let best = 0;
      open.forEach((o, i) => {
        if (Math.abs(m - o) < Math.abs(m - open[best])) best = i;
      });
      root.querySelectorAll<HTMLElement>('.strings div').forEach((d) => {
        const i = Number(d.dataset.s);
        d.classList.toggle('on', i === best);
        d.classList.toggle('ok', i === best && near === open[i] && Math.abs(cents) <= 5);
      });
    });
    cleanup = unsub;
  };

  const start = async () => {
    const err = await ensureInput();
    if (err) {
      q('[data-err]').textContent = err;
      q('[data-err]').style.display = '';
      return;
    }
    q('[data-enable]').style.display = 'none';
    listen();
  };
  if (audio.ready && (audio.micActive || settings.demo)) listen();
  else {
    q('[data-enable]').style.display = '';
    q('[data-enable]').addEventListener('click', start);
  }
}

// ---------------------------------------------------------------- Settings

export async function showSettings() {
  const root = mount(`${header('Settings', showHome)}
    <h2>Input</h2>
    <div class="card">
      <div class="row"><span class="label">Audio input<small data-dev>${audio.micActive ? esc(audio.deviceLabel) : 'Not started yet'}</small></span>
        <select name="device" style="max-width:48%"><option value="">Default</option></select></div>
      <div class="row"><span class="label">Level<small>Pick a string: the bar should jump well past the white marker</small></span><div class="meter" style="width:46%"><i data-level></i><b data-gate></b></div></div>
      <div class="row"><span class="label">Noise gate<small>Raise it if background noise shows up as notes</small></span>
        <input type="range" name="gate" min="0" max="100" value="${gateToSlider(settings.noiseFloor)}"><output name="gateOut"></output></div>
      <button data-listen style="width:100%;margin-top:6px;${audio.micActive ? 'display:none' : ''}">Start the input</button>
      <button data-check style="width:100%;margin-top:10px">Mic check</button>
      <p class="muted" data-check-msg style="font-size:14px;margin:10px 0 0">Sets the noise gate for your room and amp. Takes 6 seconds.</p>
    </div>
    <h2>Timing</h2>
    <div class="card">
      <div class="row"><span class="label">Latency offset<small>Time between playing a note and the app hearing it</small></span>
        <input type="range" name="latency" min="0" max="300" step="5" value="${Math.round(settings.latency * 1000)}"><output name="latOut">${Math.round(settings.latency * 1000)} ms</output></div>
      <button data-calib style="width:100%;margin-top:6px">Calibrate by playing along…</button>
      <div class="row"><span class="label">Hit window</span>
        <select name="window"><option value="easy">Easy (±160 ms)</option><option value="normal">Normal (±120 ms)</option><option value="hard">Hard (±80 ms)</option></select></div>
    </div>
    <h2>Gameplay</h2>
    <div class="card">
      <div class="row"><span class="label">Any octave counts<small>Accept the right note name in a different octave</small></span>${toggle('octave', settings.octaveOk)}</div>
      <div class="row"><span class="label">Note speed<small>How fast notes scroll (spacing on screen)</small></span>
        <input type="range" name="zoom" min="120" max="480" step="20" value="${settings.zoom}"><output name="zoomOut">${settings.zoom}</output></div>
      <div class="row"><span class="label">Demo mode<small>The app plays the notes itself (to try it without a guitar)</small></span>${toggle('demo', settings.demo)}</div>
    </div>
    <div class="notice error" data-err style="display:none"></div>`);
  bindBack(root, showHome);
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;

  q<HTMLSelectElement>('[name=window]').value = settings.hitWindow;
  const devSel = q<HTMLSelectElement>('[name=device]');
  const fillDevices = async () => {
    try {
      const devs = await audio.listInputs();
      devSel.innerHTML =
        '<option value="">Default</option>' +
        devs.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || `Input ${i + 1}`)}</option>`).join('');
      devSel.value = settings.deviceId;
    } catch {
      /* ignore */
    }
  };
  fillDevices();

  const gateOut = q<HTMLOutputElement>('[name=gateOut]');
  const gateMarker = q<HTMLElement>('[data-gate]');
  const showGate = () => {
    gateOut.value = `${Math.round(20 * Math.log10(settings.noiseFloor))} dB`;
    gateMarker.style.left = `${levelToPct(settings.noiseFloor)}%`;
  };
  showGate();

  let det: NoteDetector | null = null;
  const level = q<HTMLElement>('[data-level]');
  let peak = 0;
  let raw = 0; // loudest raw sample, to spot clipping
  let sample: number[] | null = null; // loudness readings while a mic check runs
  const meter = () => {
    det = new NoteDetector(audio.sampleRate);
    const unsub = audio.onHop((s, t) => {
      const r = det!.push(s, t);
      for (const v of s) raw = Math.max(raw, Math.abs(v));
      sample?.push(r.frame.rms);
      peak = Math.max(r.frame.rms, peak * 0.85);
      level.style.width = `${levelToPct(peak)}%`;
    });
    cleanup = unsub;
  };
  if (audio.micActive) meter();

  const startInput = async () => {
    try {
      await audio.startMic(settings.deviceId || undefined);
      q('[data-dev]').textContent = audio.deviceLabel;
      q('[data-listen]').style.display = 'none';
      q('[data-err]').style.display = 'none';
      await fillDevices();
      cleanup?.();
      meter();
    } catch (err) {
      q('[data-err]').textContent = micErrorText(err);
      q('[data-err]').style.display = '';
    }
  };
  q('[data-listen]').addEventListener('click', startInput);
  q('[data-check]').addEventListener('click', async () => {
    const btn = q<HTMLButtonElement>('[data-check]');
    const msg = q('[data-check-msg]');
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    btn.disabled = true;
    if (!audio.micActive) await startInput();
    if (audio.micActive) {
      msg.textContent = 'Amp on, but stay quiet…';
      await wait(600); // let the tap on the screen die away
      const quiet: number[] = (sample = []);
      await wait(2000);
      msg.textContent = 'Now play a few single notes…';
      const played: number[] = (sample = []);
      raw = 0;
      await wait(3500);
      sample = null;
      if (!root.isConnected) return;
      if (!quiet.length || !played.length) {
        msg.textContent = 'No sound arrived from the mic. Tap Mic check to try again.';
      } else {
        const res = assessMic(quiet, played, raw);
        settings.noiseFloor = res.noiseFloor;
        persist();
        q<HTMLInputElement>('[name=gate]').value = String(gateToSlider(res.noiseFloor));
        showGate();
        msg.textContent = {
          good: 'Sounds good. The noise gate is set.',
          quiet: "That was very quiet. Move the phone closer to the amp or turn it up, then check again.",
          clipping: 'Too loud: the mic is distorting. Move the phone back or turn the amp down, then check again.',
          noisy: "The background is nearly as loud as the guitar. Move closer to the amp or cut its hum, then check again.",
        }[res.verdict];
      }
    }
    btn.disabled = false;
  });
  devSel.addEventListener('change', () => {
    settings.deviceId = devSel.value;
    persist();
    startInput();
  });
  q<HTMLInputElement>('[name=gate]').addEventListener('input', (e) => {
    settings.noiseFloor = sliderToGate(Number((e.target as HTMLInputElement).value));
    persist();
    showGate();
  });
  q<HTMLInputElement>('[name=latency]').addEventListener('input', (e) => {
    settings.latency = Number((e.target as HTMLInputElement).value) / 1000;
    q<HTMLOutputElement>('[name=latOut]').value = `${Math.round(settings.latency * 1000)} ms`;
    persist();
  });
  q('[data-calib]').addEventListener('click', showCalibrate);
  q<HTMLSelectElement>('[name=window]').addEventListener('change', (e) => {
    settings.hitWindow = (e.target as HTMLSelectElement).value as Settings['hitWindow'];
    persist();
  });
  q<HTMLInputElement>('[name=octave]').addEventListener('change', (e) => {
    settings.octaveOk = (e.target as HTMLInputElement).checked;
    persist();
  });
  q<HTMLInputElement>('[name=zoom]').addEventListener('input', (e) => {
    settings.zoom = Number((e.target as HTMLInputElement).value);
    q<HTMLOutputElement>('[name=zoomOut]').value = String(settings.zoom);
    persist();
  });
  q<HTMLInputElement>('[name=demo]').addEventListener('change', (e) => {
    settings.demo = (e.target as HTMLInputElement).checked;
    persist();
  });
}

// Noise gate slider: 0..100 → −66 dB … −26 dB
function sliderToGate(v: number) {
  return Math.pow(10, (-66 + v * 0.4) / 20);
}
function gateToSlider(g: number) {
  return Math.round((20 * Math.log10(g) + 66) / 0.4);
}
// Level meter: −70 dB … 0 dB
function levelToPct(rms: number) {
  const db = 20 * Math.log10(Math.max(rms, 1e-5));
  return Math.max(0, Math.min(100, ((db + 70) / 70) * 100));
}

// ---------------------------------------------------------------- Latency calibration

function showCalibrate() {
  const CLICKS = 8;
  const BPM = 90;
  const root = mount(`${header('Calibrate timing', showSettings)}
    <div class="card center">
      <p>You'll hear 4 count-in clicks, then ${CLICKS} more. <b>Pick any string exactly on each of the ${CLICKS} clicks.</b></p>
      <p class="muted" style="font-size:14px">Keep the phone where you'll play, with its volume up. The app ignores its own clicks.</p>
      <div class="calib-dots">${Array.from({ length: CLICKS }, () => '<i></i>').join('')}</div>
      <p data-msg class="muted"></p>
      <div class="actions"><button class="primary" data-go>Start</button></div>
    </div>`);
  bindBack(root, showSettings);
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const dots = [...root.querySelectorAll<HTMLElement>('.calib-dots i')];

  q('[data-go]').addEventListener('click', async () => {
    const err = await ensureInput();
    if (err) {
      q('[data-msg]').textContent = err;
      return;
    }
    if (settings.demo) {
      q('[data-msg]').textContent = 'Turn off demo mode first: calibration needs your guitar.';
      return;
    }
    q('[data-go]').setAttribute('disabled', '');
    q('[data-msg]').textContent = 'Get ready…';
    dots.forEach((d) => d.classList.remove('hit', 'now'));
    const ctx = audio.ctx!;
    const spb = 60 / BPM;
    const t0 = ctx.currentTime + 0.5;
    const clicks: number[] = [];
    for (let i = 0; i < 4 + CLICKS; i++) {
      const at = t0 + i * spb;
      playClick(ctx, ctx.destination, at, i % 4 === 0, settings.headphones);
      if (i >= 4) clicks.push(at);
    }
    const det = new NoteDetector(ctx.sampleRate, { noiseFloor: settings.noiseFloor });
    const onsets: number[] = [];
    const unsub = audio.onHop((s, t) => {
      const r = det.push(s, t);
      if (r.onset !== null && r.onset > t0 + 3.5 * spb) onsets.push(r.onset);
    });
    cleanup = unsub;
    const timer = setInterval(() => {
      const now = ctx.currentTime;
      dots.forEach((d, i) => {
        d.classList.toggle('now', Math.abs(now - clicks[i]) < 0.12);
        if (onsets.some((o) => Math.abs(o - clicks[i]) < 0.3)) d.classList.add('hit');
      });
      if (now - 4 * spb > t0 && now < clicks[0]) q('[data-msg]').textContent = 'Play on the next clicks!';
      if (now > clicks[CLICKS - 1] + 0.5) {
        clearInterval(timer);
        unsub();
        const offsets = clicks
          .map((c) => {
            const near = onsets.filter((o) => o > c - 0.15 && o < c + 0.35).sort((a, b) => Math.abs(a - c) - Math.abs(b - c))[0];
            return near === undefined ? null : near - c;
          })
          .filter((x): x is number => x !== null)
          .sort((a, b) => a - b);
        q('[data-go]').removeAttribute('disabled');
        q('[data-go]').textContent = 'Try again';
        if (offsets.length < CLICKS / 2) {
          q('[data-msg]').textContent = `Only heard ${offsets.length} of ${CLICKS} notes. Play a bit louder, or lower the noise gate, and try again.`;
          return;
        }
        const median = offsets[offsets.length >> 1];
        const value = Math.max(0, Math.min(0.3, median));
        q('[data-msg]').innerHTML = `Measured delay: <b>${Math.round(median * 1000)} ms</b> (from ${offsets.length} notes). <button class="primary" data-save style="margin-left:8px">Use it</button>`;
        q('[data-save]').addEventListener('click', () => {
          settings.latency = value;
          persist();
          showSettings();
        });
      }
    }, 30);
    const prev = cleanup;
    cleanup = () => {
      clearInterval(timer);
      prev?.();
    };
  });
}

// ---------------------------------------------------------------- Import

export function showImport() {
  const root = mount(`${header('Import a song', showHome)}
    <label class="drop"><input type="file" data-file>
      <div style="font-size:20px;font-weight:700">Choose a file</div>
      <div class="muted">MIDI (.mid) or Guitar Pro (.gp, .gpx, .gp5, .gp4, .gp3)</div>
    </label>
    <div class="notice error" data-err style="display:none"></div>
    <div data-tracks></div>
    <p class="muted" style="font-size:14px">Guitar Pro files give the exact string and fret for every note. For MIDI files the app works out a comfortable fingering. Chords are reduced to their top note for now.</p>`);
  bindBack(root, showHome);
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const err = (m: string) => {
    q('[data-err]').textContent = m;
    q('[data-err]').style.display = m ? '' : 'none';
  };

  q<HTMLInputElement>('[data-file]').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    err('');
    q('[data-tracks]').innerHTML = '<p class="muted">Reading…</p>';
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const cands = await parseFile(bytes, file.name);
      if (!cands.length) throw new Error('No playable tracks with notes were found in this file.');
      q('[data-tracks]').innerHTML = `<h2>Pick the part to learn</h2><div class="list">${cands
        .map(
          (c, i) =>
            `<button class="song" data-i="${i}"><div class="main"><div class="title">${esc(c.name)}</div><div class="desc">${esc(c.detail)}</div></div><div class="best">${i === 0 ? 'Suggested' : ''}</div></button>`,
        )
        .join('')}</div>`;
      on(root, '[data-i]', 'click', async (_, el) => {
        const song = cands[Number(el.dataset.i)].build();
        if (!song.notes.length) return err('That track has no notes the guitar can play.');
        await putSong(song).catch(() => {});
        showSetup(song);
      });
    } catch (ex) {
      q('[data-tracks]').innerHTML = '';
      err((ex as Error).message || 'Could not read that file.');
    }
  });
}

async function parseFile(bytes: Uint8Array, name: string): Promise<ImportCandidate[]> {
  const isMidi = bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64; // "MThd"
  if (isMidi || /\.midi?$/i.test(name)) {
    const { parseMidi } = await import('../song/import-midi');
    return parseMidi(bytes, name);
  }
  const { parseGuitarPro } = await import('../song/import-gp');
  try {
    return await parseGuitarPro(bytes, name);
  } catch {
    throw new Error("That file isn't a MIDI or Guitar Pro file this app can read.");
  }
}

