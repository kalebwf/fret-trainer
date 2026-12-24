/** One note to play. Times are in song seconds (at 100% speed). */
export interface NoteEvent {
  time: number;
  dur: number;
  midi: number;
  /** 0 = lowest string (low E in standard tuning) … 5 = highest. */
  string: number;
  fret: number;
}

export interface Beat {
  time: number;
  downbeat: boolean;
}

export interface Section {
  name: string;
  time: number;
}

export interface Song {
  id: string;
  title: string;
  artist?: string;
  source: 'exercise' | 'midi' | 'gp';
  /** 1 (easiest) … 5 */
  difficulty?: number;
  description?: string;
  bpm: number;
  beatsPerBar: number;
  /** Open-string MIDI notes, lowest string first. */
  tuning: number[];
  notes: NoteEvent[];
  beats: Beat[];
  sections: Section[];
  duration: number;
}

export const STANDARD_TUNING = [40, 45, 50, 55, 59, 64];
export const STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(midi: number, withOctave = true): string {
  const m = Math.round(midi);
  const name = NAMES[((m % 12) + 12) % 12];
  return withOctave ? `${name}${Math.floor(m / 12) - 1}` : name;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

/** Evenly spaced beats from `from` up to (not including) `to` (seconds), for a fixed tempo. */
export function makeBeats(bpm: number, beatsPerBar: number, to: number, from = 0): Beat[] {
  const spb = 60 / bpm;
  const beats: Beat[] = [];
  let i = Math.ceil(from / spb - 1e-9);
  for (; i * spb < to - 1e-9; i++) {
    beats.push({ time: i * spb, downbeat: ((i % beatsPerBar) + beatsPerBar) % beatsPerBar === 0 });
  }
  return beats;
}

/** Bar start times derived from the song's downbeats. */
export function barTimes(song: Song): number[] {
  const bars = song.beats.filter((b) => b.downbeat && b.time >= 0).map((b) => b.time);
  return bars.length ? bars : [0];
}

/** Keep one note per onset (the highest), drop overlaps, sort. */
export function monophonic(notes: NoteEvent[]): NoteEvent[] {
  const sorted = [...notes].sort((a, b) => a.time - b.time || b.midi - a.midi);
  const out: NoteEvent[] = [];
  for (const n of sorted) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.time - n.time) < 0.02) continue; // same onset: keep highest
    if (prev && prev.time + prev.dur > n.time) prev.dur = Math.max(0.05, n.time - prev.time);
    out.push({ ...n });
  }
  return out;
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
