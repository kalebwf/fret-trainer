import { describe, expect, it } from 'vitest';
import { Engine, type EngineOptions } from '../src/game/engine';
import { loopRange } from '../src/game/practice';
import { EXERCISES } from '../src/song/exercises';
import { assignFingering } from '../src/song/fingering';
import { STANDARD_TUNING, type NoteEvent } from '../src/song/model';

const opts: EngineOptions = { good: 0.12, perfect: 0.05, octaveOk: false, waitMode: false, detectLag: 0.12 };
const note = (time: number, midi: number): NoteEvent => ({ time, dur: 0.4, midi, string: 0, fret: midi - 40 });

describe('engine matching', () => {
  const notes = [note(1, 40), note(1.5, 43), note(2, 45), note(2.5, 45)];

  it('grades on-time, slightly early and late notes', () => {
    const e = new Engine(notes, opts);
    expect(e.onDetection(1.01, 40).judgement?.grade).toBe('perfect');
    expect(e.onDetection(1.42, 43).judgement?.grade).toBe('good'); // 80 ms early
    expect(e.onDetection(2.09, 45).judgement?.grade).toBe('good'); // 90 ms late
    expect(e.counts).toMatchObject({ perfect: 1, good: 2, miss: 0 });
  });

  it('counts a wrong pitch as wrong and breaks the streak, without using up the note', () => {
    const e = new Engine(notes, opts);
    e.onDetection(1, 40);
    const r = e.onDetection(1.5, 44);
    expect(r.wrong).toBe(true);
    expect(e.streak).toBe(0);
    expect(e.onDetection(1.52, 43).judgement?.grade).toBe('perfect');
  });

  it('marks notes missed once their window (plus detector lag) has passed', () => {
    const e = new Engine(notes, opts);
    expect(e.update(1.2)).toEqual([]);
    expect(e.update(1.25).map((j) => j.index)).toEqual([0]);
    expect(e.counts.miss).toBe(1);
  });

  it('a repeated note is matched to the nearest pending copy', () => {
    const e = new Engine(notes, opts);
    e.update(2.4); // first three missed
    expect(e.onDetection(2.48, 45).judgement?.index).toBe(3);
  });

  it('accepts other octaves only when allowed', () => {
    expect(new Engine(notes, opts).onDetection(1, 52).judgement).toBeNull();
    expect(new Engine(notes, { ...opts, octaveOk: true }).onDetection(1, 52).judgement?.grade).toBe('perfect');
  });

  it('ignores playing between notes', () => {
    const e = new Engine(notes, opts);
    expect(e.onDetection(5, 50)).toEqual({ judgement: null, wrong: false });
  });

  it('wait mode only accepts the next note and never misses', () => {
    const e = new Engine(notes, { ...opts, waitMode: true });
    expect(e.update(10)).toEqual([]);
    expect(e.onDetection(1, 43).wrong).toBe(true);
    expect(e.onDetection(1, 40).judgement?.index).toBe(0);
    expect(e.nextPending()).toBe(1);
  });

  it('windows scale with practice speed', () => {
    const e = new Engine(notes, opts);
    e.speed = 0.5; // 120 ms real = 60 ms of song time
    expect(e.onDetection(1.09, 40).judgement).toBeNull();
    expect(e.onDetection(1.05, 40).judgement?.grade).toBe('good');
  });

  it('multiplier grows every 10 hits up to ×4', () => {
    const many = Array.from({ length: 40 }, (_, i) => note(i * 0.5, 40));
    const e = new Engine(many, opts);
    many.forEach((n) => e.onDetection(n.time, 40));
    expect(e.multiplier).toBe(4);
    expect(e.accuracy).toBe(1);
  });

  it('loop reset clears only the looped notes', () => {
    const e = new Engine(notes, opts);
    notes.forEach((n) => e.onDetection(n.time, n.midi));
    e.resetRange(2, 3);
    expect(e.state).toEqual(['perfect', 'perfect', null, null]);
    expect(e.nextPending()).toBe(2);
  });
});

describe('exercises', () => {
  it('all parse, have notes in order, and match their tuning', () => {
    expect(EXERCISES.length).toBeGreaterThanOrEqual(10);
    for (const ex of EXERCISES) {
      expect(ex.notes.length).toBeGreaterThan(8);
      ex.notes.forEach((n, i) => {
        expect(n.midi).toBe(STANDARD_TUNING[n.string] + n.fret);
        if (i) expect(n.time).toBeGreaterThan(ex.notes[i - 1].time);
      });
      expect(ex.duration).toBeGreaterThanOrEqual(ex.notes[ex.notes.length - 1].time);
    }
  });

  it('loop bar ranges map to times', () => {
    const ex = EXERCISES[0]; // 70 bpm, 4/4
    const bar = (4 * 60) / 70;
    expect(loopRange(ex, [2, 3])).toEqual([bar, bar * 3]);
  });
});

describe('fingering solver', () => {
  it('keeps an open-position scale in open position', () => {
    const cMajor = [48, 50, 52, 53, 55, 57, 59, 60];
    const f = assignFingering(cMajor);
    expect(Math.max(...f.map((x) => x.fret))).toBeLessThanOrEqual(3);
    f.forEach((x, i) => expect(STANDARD_TUNING[x.string] + x.fret).toBe(cMajor[i]));
  });

  it('keeps neighbouring fretted notes within a normal stretch', () => {
    const am = [45, 48, 50, 52, 55, 57, 60, 62, 64, 67, 69, 72];
    const f = assignFingering(am);
    f.forEach((x, i) => expect(STANDARD_TUNING[x.string] + x.fret).toBe(am[i]));
    const fretted = f.map((x) => x.fret).filter((x) => x > 0);
    for (let i = 1; i < fretted.length; i++) expect(Math.abs(fretted[i] - fretted[i - 1])).toBeLessThanOrEqual(3);
  });

  it('stays up the neck for a high riff instead of jumping around', () => {
    const riff = [69, 72, 74, 72, 69, 67, 69]; // A minor around the 10th–12th fret area
    const f = assignFingering(riff);
    const frets = f.map((x) => x.fret);
    expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(5);
  });

  it('moves out-of-range notes into range by octaves', () => {
    const f = assignFingering([28, 100]);
    expect(STANDARD_TUNING[f[0].string] + f[0].fret).toBe(40);
    expect(STANDARD_TUNING[f[1].string] + f[1].fret).toBe(76);
  });
});
