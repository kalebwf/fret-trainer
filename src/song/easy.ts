import type { NoteEvent, Song } from './model';

/** How far from the beat (in beats) a note may sit and still count as on it. */
const ON_BEAT = 0.13;

/**
 * Easy mode: keep only the notes that land on a beat, so nothing is faster than quarter notes.
 * Bars, beats and sections stay the same. Returns null if that would change nothing or leave nothing.
 */
export function easyVersion(song: Song): Song | null {
  const { beats } = song;
  if (beats.length < 2) return null;
  let b = 0;
  let lastBeat = -1;
  const notes: NoteEvent[] = [];
  for (const n of song.notes) {
    while (b + 1 < beats.length && Math.abs(beats[b + 1].time - n.time) <= Math.abs(beats[b].time - n.time)) b++;
    const len = b + 1 < beats.length ? beats[b + 1].time - beats[b].time : beats[b].time - beats[b - 1].time;
    if (b === lastBeat || Math.abs(n.time - beats[b].time) > ON_BEAT * len) continue;
    lastBeat = b;
    notes.push({ ...n, dur: Math.max(n.dur, len * 0.9) });
  }
  if (!notes.length || notes.length === song.notes.length) return null;
  notes.forEach((n, i) => {
    if (notes[i + 1]) n.dur = Math.min(n.dur, notes[i + 1].time - n.time);
  });
  return { ...song, notes };
}
