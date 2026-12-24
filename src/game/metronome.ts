import { midiToFreq, type Beat, type NoteEvent } from '../song/model';
import { playClick } from '../audio/click';
import type { SongClock } from './clock';

const LOOKAHEAD = 0.2;

/**
 * Schedules metronome clicks (and optional guide tones for each note) on the audio clock,
 * a little ahead of time so they play exactly on the beat.
 */
export class Metronome {
  clicks = true;
  guide = false;
  headphones = false;
  private nextBeat = 0;
  private nextNote = 0;
  private out: GainNode;

  constructor(
    private ctx: AudioContext,
    private clock: SongClock,
    private beats: Beat[],
    private notes: NoteEvent[],
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(ctx.destination);
  }

  /** Call after a jump so scheduling resumes from the new position. */
  reset(songTime: number) {
    this.nextBeat = this.beats.findIndex((b) => b.time >= songTime - 1e-6);
    if (this.nextBeat < 0) this.nextBeat = this.beats.length;
    this.nextNote = this.notes.findIndex((n) => n.time >= songTime - 1e-6);
    if (this.nextNote < 0) this.nextNote = this.notes.length;
  }

  /** Call every animation frame. `limit` = don't schedule past this song time (loop end). */
  tick(limit = Infinity) {
    if (!this.clock.running) return;
    const horizon = this.clock.songAt(this.ctx.currentTime + LOOKAHEAD * this.clock.speed);
    const now = this.ctx.currentTime;
    while (this.nextBeat < this.beats.length && this.beats[this.nextBeat].time <= Math.min(horizon, limit)) {
      const b = this.beats[this.nextBeat++];
      if (this.clicks) playClick(this.ctx, this.out, Math.max(now, this.clock.audioAt(b.time)), b.downbeat, this.headphones);
    }
    while (this.nextNote < this.notes.length && this.notes[this.nextNote].time <= Math.min(horizon, limit)) {
      const n = this.notes[this.nextNote++];
      if (this.guide) this.tone(Math.max(now, this.clock.audioAt(n.time)), n.midi, n.dur / this.clock.speed);
    }
  }

  private tone(at: number, midi: number, dur: number) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = midiToFreq(midi);
    const len = Math.min(Math.max(dur, 0.1), 1.5);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.07, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(g).connect(this.out);
    o.start(at);
    o.stop(at + len + 0.02);
  }

  dispose() {
    this.out.disconnect();
  }
}
