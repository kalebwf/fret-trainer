import { describe, expect, it } from 'vitest';
import { renderClick } from '../src/audio/click';
import { assessMic } from '../src/audio/miccheck';
import { NoteDetector } from '../src/audio/detector';
import { HOP } from '../src/audio/pitch';
import { renderPerformance } from '../src/audio/synth';
import { Engine } from '../src/game/engine';
import { EXERCISES } from '../src/song/exercises';
import { midiToFreq, type Song } from '../src/song/model';
import { guideToneOn } from '../src/storage';

const LEAD = 0.5;

function addClicks(audio: Float32Array, sr: number, times: number[], gain: number) {
  times.forEach((t, k) => {
    const c = renderClick(sr, k % 4 === 0);
    const s = Math.round(t * sr);
    for (let i = 0; i < c.length && s + i < audio.length; i++) audio[s + i] += c[i] * gain;
  });
}

function detect(audio: Float32Array, sr: number) {
  const det = new NoteDetector(sr);
  const notes = [];
  let onsets = 0;
  for (let i = 0; i + HOP <= audio.length; i += HOP) {
    const r = det.push(audio.subarray(i, i + HOP), (i + HOP) / sr);
    notes.push(...r.detections);
    if (r.onset !== null) onsets++;
  }
  return { notes, onsets };
}

/** A guitar amp heard by a phone: overdrive, mains hum, hiss, and optionally the phone's own click. */
function throughPhone(song: Song, sr: number, o: { drive: number; hum: number; hiss: number; click: number }) {
  const audio = renderPerformance(
    song.notes.map((n) => ({ time: LEAD + n.time, freq: midiToFreq(n.midi), dur: n.dur + 0.05 })),
    sr,
    LEAD + song.duration + 1,
  );
  let seed = 11;
  for (let i = 0; i < audio.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const t = i / sr;
    const x = o.drive ? Math.tanh(audio[i] * o.drive) * 0.3 : audio[i];
    audio[i] =
      x + o.hum * (Math.sin(2 * Math.PI * 60 * t) + 0.5 * Math.sin(2 * Math.PI * 120 * t)) + o.hiss * ((seed / 2 ** 31) - 1);
  }
  if (o.click) addClicks(audio, sr, song.beats.map((b) => LEAD + b.time), o.click);
  return audio;
}

function score(song: Song, audio: Float32Array, sr: number) {
  const { notes } = detect(audio, sr);
  const eng = new Engine(song.notes, { good: 0.12, perfect: 0.05, octaveOk: false, waitMode: false, detectLag: 0.12 });
  for (const d of notes) {
    eng.update(d.time - LEAD);
    eng.onDetection(d.time - LEAD, d.midi);
  }
  eng.update(Infinity);
  return eng.counts;
}

describe('the phone hearing its own click', () => {
  for (const sr of [44100, 48000]) {
    for (const gain of [0.02, 0.1, 0.3, 1]) {
      it(`${sr} Hz, click level ${gain}: nothing detected`, () => {
        const audio = new Float32Array(sr * 6);
        addClicks(audio, sr, Array.from({ length: 10 }, (_, i) => 0.3 + i * 0.5), gain);
        expect(detect(audio, sr)).toEqual({ notes: [], onsets: 0 });
      });
    }
  }
});

describe('the click through a small speaker that distorts', () => {
  for (const gain of [0.05, 0.15, 0.4]) {
    it(`heard at level ${gain}: nothing detected`, () => {
      const sr = 48000;
      const audio = new Float32Array(sr * 6);
      addClicks(audio, sr, Array.from({ length: 10 }, (_, i) => 0.3 + i * 0.5), 1);
      // About 5% second-harmonic-type distortion, which creates tones at the partials' spacing.
      for (let i = 0; i < audio.length; i++) audio[i] = (audio[i] + 0.05 * audio[i] ** 2) * gain;
      expect(detect(audio, sr)).toEqual({ notes: [], onsets: 0 });
    });
  }
});

describe('exercises through an amp and phone mic, with the click on the speaker', () => {
  for (const song of EXERCISES) {
    for (const [name, o] of Object.entries({
      clean: { drive: 0, hum: 0.002, hiss: 0.002, click: 0.3 },
      'light overdrive': { drive: 4, hum: 0.002, hiss: 0.002, click: 0.3 },
    })) {
      it(`${song.title}, ${name}`, () => {
        const c = score(song, throughPhone(song, 48000, o), 48000);
        expect({ miss: c.miss, wrong: c.wrong }).toEqual({ miss: 0, wrong: 0 });
      });
    }
  }
});

describe('settings for a phone speaker', () => {
  it('blocks the guide tone without headphones, even if it was saved as on', () => {
    expect(guideToneOn({ guideTone: true, headphones: false })).toBe(false);
    expect(guideToneOn({ guideTone: true, headphones: true })).toBe(true);
  });
});

describe('mic check', () => {
  const flat = (v: number) => Array(100).fill(v) as number[];
  it('sets the gate above the hum and judges the level', () => {
    expect(assessMic(flat(0.003), flat(0.08), 0.4)).toEqual({ noiseFloor: 0.006, verdict: 'good' });
    expect(assessMic(flat(0.0002), flat(0.002), 0.01).verdict).toBe('quiet');
    expect(assessMic(flat(0.02), flat(0.05), 0.3).verdict).toBe('noisy');
    expect(assessMic(flat(0.003), flat(0.4), 1).verdict).toBe('clipping');
  });
  it('never suggests a gate outside the slider range', () => {
    expect(assessMic(flat(0), flat(0.1), 0.2).noiseFloor).toBeGreaterThan(0.0005);
    expect(assessMic(flat(0.5), flat(0.5), 0.7).noiseFloor).toBeLessThanOrEqual(0.0502);
  });
});
