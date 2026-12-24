import { describe, expect, it } from 'vitest';
import { EXERCISES, LEVELS, fromTab } from '../src/song/exercises';
import { easyVersion } from '../src/song/easy';
import type { Song } from '../src/song/model';

/** Gaps between note starts, in beats. */
const gaps = (s: Song) => s.notes.slice(1).map((n, i) => ((n.time - s.notes[i].time) * s.bpm) / 60);
const quick = (s: Song) => gaps(s).filter((g) => g < 0.99).length / gaps(s).length;

describe('levels', () => {
  it('level 1 never goes faster than quarter notes, at an easy tempo', () => {
    for (const s of LEVELS[0].songs) {
      expect(Math.min(...gaps(s)), s.title).toBeGreaterThan(0.99);
      expect(s.bpm, s.title).toBeLessThanOrEqual(70);
    }
  });

  it('level 2 never has more than one pair of 8th notes in a bar', () => {
    for (const s of LEVELS[1].songs) {
      const perBar = new Map<number, number>();
      s.notes.forEach((n) => {
        const beat = (n.time * s.bpm) / 60;
        if (Math.abs(beat - Math.round(beat)) > 0.01) perBar.set(Math.floor(beat / 4), (perBar.get(Math.floor(beat / 4)) ?? 0) + 1);
      });
      expect(perBar.size, s.title).toBeGreaterThan(0);
      expect(Math.max(...perBar.values()), s.title).toBe(1);
    }
  });

  it('each level has a bigger share of 8th notes than the one before', () => {
    const avg = LEVELS.map((l) => l.songs.reduce((a, s) => a + quick(s), 0) / l.songs.length);
    for (let i = 1; i < avg.length; i++) expect(avg[i]).toBeGreaterThan(avg[i - 1]);
  });

  it('has unique ids and rejects bars that do not add up', () => {
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
    const meta = { id: 'x', title: 'x', difficulty: 1, description: '', bpm: 60 };
    expect(() => fromTab(meta, 'E0 E0 E0 | E0')).toThrow(/add up/);
  });
});

describe('easy mode', () => {
  it('leaves nothing faster than quarter notes, in any exercise', () => {
    for (const s of EXERCISES) {
      const e = easyVersion(s);
      if (!e) continue;
      expect(Math.min(...gaps(e)), s.title).toBeGreaterThan(0.99);
      expect(e.beats).toBe(s.beats);
      e.notes.forEach((n, i) => {
        if (e.notes[i + 1]) expect(n.time + n.dur).toBeLessThanOrEqual(e.notes[i + 1].time + 1e-9);
      });
    }
  });

  it('is not offered when there is nothing to simplify', () => {
    for (const s of LEVELS[0].songs) expect(easyVersion(s), s.title).toBeNull();
    for (const s of LEVELS[3].songs) expect(easyVersion(s), s.title).not.toBeNull();
  });
});
