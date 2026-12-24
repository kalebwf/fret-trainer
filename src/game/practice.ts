import { barTimes, type Beat, type Song } from '../song/model';

export interface PracticeOptions {
  /** 0.5 … 1 */
  speed: number;
  /** Pause the song at each note until it's played correctly. */
  waitMode: boolean;
  /** Loop bars [from, to] (1-based, inclusive), or null for the whole song. */
  loopBars: [number, number] | null;
  /** Only play the notes that land on a beat. */
  easy?: boolean;
}

export const DEFAULT_PRACTICE: PracticeOptions = { speed: 1, waitMode: false, loopBars: null };

/** Convert a 1-based inclusive bar range to song times [start, end). */
export function loopRange(song: Song, bars: [number, number] | null): [number, number] | null {
  if (!bars) return null;
  const starts = barTimes(song);
  const a = Math.max(1, Math.min(bars[0], starts.length));
  const b = Math.max(a, Math.min(bars[1], starts.length));
  const start = starts[a - 1];
  const end = starts[b] ?? song.duration;
  return [start, end];
}

export function barCount(song: Song): number {
  return barTimes(song).length;
}

/** Which bar (1-based) a song time falls in. */
export function barAt(song: Song, t: number): number {
  const starts = barTimes(song);
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= t + 1e-6) i++;
  return i + 1;
}

/** One bar of count-in clicks before `start`. */
export function countInBeats(song: Song, start: number): Beat[] {
  const spb = secondsPerBeatAt(song, start);
  const n = song.beatsPerBar || 4;
  const out: Beat[] = [];
  for (let k = n; k >= 1; k--) out.push({ time: start - k * spb, downbeat: k === n });
  return out;
}

export function secondsPerBeatAt(song: Song, t: number): number {
  const b = song.beats;
  for (let i = 0; i + 1 < b.length; i++) {
    if (b[i + 1].time > t + 1e-6) return b[i + 1].time - b[i].time;
  }
  return 60 / song.bpm;
}
