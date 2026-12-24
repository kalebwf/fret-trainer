import { describe, expect, it } from 'vitest';
import { NoteDetector, type NoteDetection } from '../src/audio/detector';
import { HOP, PitchTracker } from '../src/audio/pitch';
import { pluck, renderPerformance } from '../src/audio/synth';
import { STANDARD_TUNING, midiToFreq } from '../src/song/model';

const SR = 48000;

function run(samples: Float32Array, sr = SR) {
  const det = new NoteDetector(sr);
  const found: NoteDetection[] = [];
  for (let i = 0; i + HOP <= samples.length; i += HOP) {
    const r = det.push(samples.subarray(i, i + HOP), (i + HOP) / sr);
    found.push(...r.detections);
  }
  return found;
}

describe('pitch tracking on plucked strings', () => {
  for (const sr of [44100, 48000]) {
    for (const open of STANDARD_TUNING) {
      for (const fret of [0, 5, 12]) {
        const midi = open + fret;
        it(`${sr} Hz: string ${open} fret ${fret} → MIDI ${midi} within ±10 cents`, () => {
          const sig = pluck(midiToFreq(midi), sr, 0.8, 0.5, midi);
          const tr = new PitchTracker(sr);
          const cents: number[] = [];
          for (let i = 0; i + HOP <= sig.length; i += HOP) {
            const f = tr.push(sig.subarray(i, i + HOP), 0);
            if (f.valid && i > sr * 0.06) cents.push((f.midi - midi) * 100);
          }
          expect(cents.length).toBeGreaterThan(20);
          const sorted = cents.sort((a, b) => a - b);
          const med = sorted[sorted.length >> 1];
          expect(Math.abs(med)).toBeLessThan(10);
        });
      }
    }
  }
});

describe('every note from E2 to E5', () => {
  it('is detected as one attack at the right pitch, for several pluck variations', () => {
    const bad: string[] = [];
    for (let midi = 40; midi <= 76; midi++) {
      for (const seed of [1, 2, 3, midi]) {
        const sig = renderPerformance([{ time: 0.1, freq: midiToFreq(midi), dur: 0.6 }], SR, 0.8);
        // renderPerformance seeds by index; vary the burst by mixing in a second seed's pluck quietly
        const alt = pluck(midiToFreq(midi), SR, 0.6, 0.5, seed);
        sig.set(alt, Math.round(0.1 * SR));
        const found = run(sig);
        if (found.length !== 1 || found[0].midi !== midi) bad.push(`${midi}/seed${seed}: ${found.map((d) => d.midi).join(',') || 'none'}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('note detector', () => {
  it('reports one attack per pluck, including the same note repeated', () => {
    const midi = 45; // open A
    const times = [0.2, 0.7, 1.2, 1.7];
    const sig = renderPerformance(times.map((t) => ({ time: t, freq: midiToFreq(midi), dur: 0.5 })), SR, 2.4);
    const found = run(sig);
    expect(found.map((d) => d.midi)).toEqual([45, 45, 45, 45]);
    found.forEach((d, i) => expect(Math.abs(d.time - times[i])).toBeLessThan(0.03));
  });

  it('follows a melody across strings with accurate timing', () => {
    const melody = [40, 43, 45, 47, 50, 52, 55, 57, 59, 62, 64, 67];
    const times = melody.map((_, i) => 0.2 + i * 0.3);
    const sig = renderPerformance(
      melody.map((m, i) => ({ time: times[i], freq: midiToFreq(m), dur: 0.29 })),
      SR,
      times[times.length - 1] + 0.6,
    );
    const found = run(sig).filter((d) => d.kind === 'attack');
    expect(found.map((d) => d.midi)).toEqual(melody);
    found.forEach((d, i) => expect(Math.abs(d.time - times[i])).toBeLessThan(0.03));
  });

  it('copes with a DC offset on the input (some interfaces add one)', () => {
    const melody = [40, 45, 50, 55, 59, 64];
    const times = melody.map((_, i) => 0.3 + i * 0.4);
    const sig = renderPerformance(melody.map((m, i) => ({ time: times[i], freq: midiToFreq(m), dur: 0.39 })), SR, 3);
    for (let i = 0; i < sig.length; i++) sig[i] += 0.25;
    expect(run(sig).map((d) => d.midi)).toEqual(melody);
  });

  it('stays quiet on silence and low noise', () => {
    const noise = new Float32Array(SR);
    for (let i = 0; i < noise.length; i++) noise[i] = (Math.random() * 2 - 1) * 0.002;
    expect(run(noise)).toEqual([]);
  });
});
