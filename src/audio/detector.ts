import { OnsetDetector } from './onset';
import { PitchTracker, WINDOW, type PitchFrame, type PitchOptions } from './pitch';

export interface NoteDetection {
  /** Audio-clock time the note started (attack time). */
  time: number;
  /** Nearest MIDI note. */
  midi: number;
  /** How far from that note, in cents (−50…+50). */
  cents: number;
  freq: number;
  kind: 'attack' | 'legato';
}

export interface DetectorResult {
  frame: PitchFrame;
  /** Smoothed fractional MIDI note, NaN when nothing clear is heard. */
  smoothMidi: number;
  detections: NoteDetection[];
  onset: number | null;
}

const ONSET_BLOCK = 256;

/**
 * Turns raw audio into "a note started" events:
 * an attack (onset + the pitch heard just after it), or a legato change
 * (hammer-on, pull-off, slide) where the pitch moves to a new note without a new attack.
 */
export class NoteDetector {
  readonly pitch: PitchTracker;
  readonly onsets: OnsetDetector;
  private recent: number[] = [];
  private pending: { time: number; votes: number[] } | null = null;
  private current: number | null = null;
  private changeCandidate: { midi: number; time: number } | null = null;
  private silentFrames = 0;

  constructor(
    readonly sampleRate: number,
    opts: Partial<PitchOptions> = {},
  ) {
    this.pitch = new PitchTracker(sampleRate, opts);
    this.onsets = new OnsetDetector(this.pitch.opts.noiseFloor);
  }

  setNoiseFloor(v: number) {
    this.pitch.opts.noiseFloor = v;
    this.onsets.noiseFloor = v;
  }

  /** Feed one hop of audio. `endTime` = audio-clock time of the hop's last sample. */
  push(hop: Float32Array, endTime: number): DetectorResult {
    const sr = this.sampleRate;
    const detections: NoteDetection[] = [];
    let onset: number | null = null;
    hop = this.pitch.filter(hop);

    for (let i = 0; i < hop.length; i += ONSET_BLOCK) {
      const block = hop.subarray(i, i + ONSET_BLOCK);
      const t = endTime - (hop.length - i) / sr;
      const o = this.onsets.push(block, t);
      if (o !== null && onset === null) onset = o;
    }
    if (onset !== null) {
      // A new attack: wait for the pitch to settle, then report it.
      if (this.pending && this.pending.votes.length) detections.push(...this.flush());
      this.pending = { time: onset, votes: [] };
      this.changeCandidate = null;
    }

    const frame = this.pitch.analyze(hop, endTime);
    let smoothMidi = NaN;
    if (frame.valid) {
      this.silentFrames = 0;
      this.recent.push(frame.midi);
      if (this.recent.length > 3) this.recent.shift();
      smoothMidi = median(this.recent);
    } else {
      this.silentFrames++;
      if (this.silentFrames >= 3) {
        this.recent = [];
        this.current = null;
        this.changeCandidate = null;
      }
    }

    const windowDur = WINDOW / sr;
    if (this.pending) {
      const p = this.pending;
      const settled = endTime - p.time >= windowDur * 0.55;
      if (settled && frame.valid) p.votes.push(frame.midi);
      const agree =
        p.votes.length >= 2 &&
        Math.round(p.votes[p.votes.length - 1]) === Math.round(p.votes[p.votes.length - 2]);
      if (agree || (p.votes.length >= 1 && endTime - p.time > 0.15)) {
        detections.push(...this.flush());
      } else if (endTime - p.time > 0.2) {
        this.pending = null; // an attack with no clear pitch (muted strum, noise)
      }
    } else if (frame.valid) {
      // No attack: look for a legato change to a new note (needs 2 frames to agree).
      const m = Math.round(smoothMidi);
      const moved = this.current === null || Math.abs(smoothMidi - this.current) > 0.7;
      if (moved) {
        if (this.changeCandidate && this.changeCandidate.midi === m) {
          detections.push(this.makeDetection(this.changeCandidate.time, smoothMidi, frame.freq, 'legato'));
          this.current = m;
          this.changeCandidate = null;
        } else {
          this.changeCandidate = { midi: m, time: endTime - windowDur * 0.5 };
        }
      } else {
        this.changeCandidate = null;
      }
    }

    return { frame, smoothMidi, detections, onset };
  }

  private flush(): NoteDetection[] {
    const p = this.pending!;
    this.pending = null;
    if (!p.votes.length) return [];
    const midi = median(p.votes.slice(-3));
    this.current = Math.round(midi);
    return [this.makeDetection(p.time, midi, 440 * Math.pow(2, (midi - 69) / 12), 'attack')];
  }

  private makeDetection(time: number, midiF: number, freq: number, kind: NoteDetection['kind']): NoteDetection {
    const midi = Math.round(midiF);
    return { time, midi, cents: Math.round((midiF - midi) * 100), freq, kind };
  }

  reset() {
    this.recent = [];
    this.pending = null;
    this.current = null;
    this.changeCandidate = null;
    this.onsets.reset();
  }
}

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
