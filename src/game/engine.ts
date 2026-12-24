import type { NoteEvent, Section } from '../song/model';

export type Grade = 'perfect' | 'good' | 'miss';
/** 'skip' = outside the practice loop, not scored. */
export type NoteState = Grade | 'skip' | null;

export interface Judgement {
  index: number;
  grade: Grade;
  /** Song seconds; positive = late. */
  delta: number;
}

export interface DetectionResult {
  judgement: Judgement | null;
  /** True when a note was due but the wrong pitch was played. */
  wrong: boolean;
}

export interface EngineOptions {
  /** Hit windows in real seconds. */
  good: number;
  perfect: number;
  octaveOk: boolean;
  waitMode: boolean;
  /** How long after a note's window closes before calling it a miss (detector delay). */
  detectLag: number;
}

const POINTS: Record<Grade, number> = { perfect: 100, good: 60, miss: 0 };

/** Matches detected notes to the song's notes and keeps score. */
export class Engine {
  state: NoteState[];
  deltas: (number | null)[];
  score = 0;
  streak = 0;
  maxStreak = 0;
  counts = { perfect: 0, good: 0, miss: 0, wrong: 0 };
  speed = 1;
  private cursor = 0;

  constructor(
    readonly notes: NoteEvent[],
    readonly opts: EngineOptions,
  ) {
    this.state = notes.map(() => null);
    this.deltas = notes.map(() => null);
  }

  get multiplier() {
    return Math.min(4, 1 + Math.floor(this.streak / 10));
  }

  get judged() {
    return this.counts.perfect + this.counts.good + this.counts.miss;
  }

  /** 0…1. Perfect counts fully, good counts 80%. */
  get accuracy() {
    const j = this.judged;
    return j ? (this.counts.perfect + this.counts.good * 0.8) / j : 1;
  }

  get done() {
    return this.cursor >= this.notes.length;
  }

  pitchMatches(note: NoteEvent, midi: number) {
    if (note.midi === midi) return true;
    return this.opts.octaveOk && (note.midi - midi) % 12 === 0;
  }

  /** The first note still waiting to be played. */
  nextPending(): number {
    let i = this.cursor;
    while (i < this.notes.length && this.state[i] !== null) i++;
    return i;
  }

  /** A note was heard at song time `time`. */
  onDetection(time: number, midi: number): DetectionResult {
    const good = this.opts.good * this.speed;
    if (this.opts.waitMode) {
      const i = this.nextPending();
      const n = this.notes[i];
      if (!n || time < n.time - good) return { judgement: null, wrong: false };
      if (this.pitchMatches(n, midi)) return { judgement: this.grade(i, time - n.time), wrong: false };
      this.counts.wrong++;
      return { judgement: null, wrong: true };
    }

    let best = -1;
    let bestDist = Infinity;
    let anyDue = false;
    let echoOfHit = false;
    for (let i = this.cursor; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time - good > time) break;
      if (Math.abs(n.time - time) > good) continue;
      if (this.state[i] !== null) {
        if (this.pitchMatches(n, midi)) echoOfHit = true; // same note heard again: not a mistake
        continue;
      }
      anyDue = true;
      const d = Math.abs(n.time - time);
      if (this.pitchMatches(n, midi) && d < bestDist) {
        best = i;
        bestDist = d;
      }
    }
    if (best >= 0) return { judgement: this.grade(best, time - this.notes[best].time), wrong: false };
    if (anyDue && !echoOfHit) {
      this.counts.wrong++;
      this.streak = 0;
      return { judgement: null, wrong: true };
    }
    return { judgement: null, wrong: false };
  }

  /** Advance to song time `time`; returns notes that just became misses. */
  update(time: number): Judgement[] {
    const out: Judgement[] = [];
    if (!this.opts.waitMode) {
      const limit = this.opts.good * this.speed + this.opts.detectLag * this.speed;
      for (let i = this.cursor; i < this.notes.length; i++) {
        const n = this.notes[i];
        if (n.time + limit >= time) break;
        if (this.state[i] === null) {
          this.state[i] = 'miss';
          this.counts.miss++;
          this.streak = 0;
          out.push({ index: i, grade: 'miss', delta: 0 });
        }
      }
    }
    while (this.cursor < this.notes.length && this.state[this.cursor] !== null) this.cursor++;
    return out;
  }

  private grade(i: number, delta: number): Judgement {
    const g: Grade = Math.abs(delta) <= this.opts.perfect * this.speed ? 'perfect' : 'good';
    this.state[i] = g;
    this.deltas[i] = delta;
    this.counts[g]++;
    this.streak++;
    this.maxStreak = Math.max(this.maxStreak, this.streak);
    this.score += POINTS[g] * this.multiplier;
    while (this.cursor < this.notes.length && this.state[this.cursor] !== null) this.cursor++;
    return { index: i, grade: g, delta };
  }

  /** Clear judgements for notes in [from, to) — used when a loop starts over. */
  resetRange(from: number, to: number) {
    this.notes.forEach((n, i) => {
      if (n.time >= from - 1e-6 && n.time < to - 1e-6) {
        this.state[i] = null;
        this.deltas[i] = null;
      }
    });
    this.cursor = this.state.findIndex((s) => s === null);
    if (this.cursor < 0) this.cursor = this.notes.length;
    this.score = 0;
    this.streak = 0;
    this.maxStreak = 0;
    this.counts = { perfect: 0, good: 0, miss: 0, wrong: 0 };
  }

  /** Mark notes outside [from, to) as not part of this session. */
  skipOutside(from: number, to: number) {
    this.notes.forEach((n, i) => {
      if (n.time < from - 1e-6 || n.time >= to - 1e-6) this.state[i] = 'skip';
    });
    this.cursor = 0;
    while (this.cursor < this.notes.length && this.state[this.cursor] !== null) this.cursor++;
  }

  /** Accuracy per section (repeats of a section are combined), for the results screen. */
  sectionStats(sections: Section[]) {
    const byName = new Map<string, { hit: number; total: number }>();
    sections.forEach((s, k) => {
      const end = sections[k + 1]?.time ?? Infinity;
      const acc = byName.get(s.name) ?? { hit: 0, total: 0 };
      byName.set(s.name, acc);
      this.notes.forEach((n, i) => {
        const st = this.state[i];
        if (n.time < s.time || n.time >= end || st === null || st === 'skip') return;
        acc.total++;
        if (st === 'perfect') acc.hit += 1;
        else if (st === 'good') acc.hit += 0.8;
      });
    });
    return [...byName].map(([name, a]) => ({ name, accuracy: a.total ? a.hit / a.total : null }));
  }

  /** Average timing offset of hits (positive = you tend to play late). */
  meanDelta(): number | null {
    const d = this.deltas.filter((x): x is number => x !== null);
    return d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
  }
}
