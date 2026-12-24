import { describe, expect, it } from 'vitest';
import { NoteDetector } from '../src/audio/detector';
import { HOP } from '../src/audio/pitch';
import { renderPerformance } from '../src/audio/synth';
import { Engine } from '../src/game/engine';
import { EXERCISES } from '../src/song/exercises';
import { midiToFreq } from '../src/song/model';

const SR = 48000;

/** Play an exercise perfectly (with small human timing jitter) through detector + engine. */
function playThrough(id: string, jitter = 0.015) {
  const song = EXERCISES.find((e) => e.id === id)!;
  let seed = 7;
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280) * 2 - 1;
  const lead = 0.5;
  const audio = renderPerformance(
    song.notes.map((n) => ({ time: lead + n.time + rand() * jitter, freq: midiToFreq(n.midi), dur: n.dur + 0.05 })),
    SR,
    lead + song.duration + 1,
  );
  const det = new NoteDetector(SR);
  const eng = new Engine(song.notes, { good: 0.12, perfect: 0.05, octaveOk: false, waitMode: false, detectLag: 0.12 });
  for (let i = 0; i + HOP <= audio.length; i += HOP) {
    const t = (i + HOP) / SR;
    for (const d of det.push(audio.subarray(i, i + HOP), t).detections) eng.onDetection(d.time - lead, d.midi);
    eng.update(t - lead);
  }
  eng.update(Infinity);
  return { song, eng };
}

describe('full exercises through detector and engine', () => {
  for (const ex of EXERCISES) {
    it(`${ex.title}: nearly every note scored`, () => {
      const { eng, song } = playThrough(ex.id);
      const missed = eng.state.map((s, i) => (s === 'miss' ? `#${i} ${song.notes[i].midi}@${song.notes[i].time.toFixed(2)}` : null)).filter(Boolean);
      expect(missed, `missed: ${missed.join(', ')}`).toHaveLength(0);
      expect(eng.counts.wrong).toBeLessThanOrEqual(1);
      expect(eng.accuracy).toBeGreaterThan(0.9);
    });
  }
});
