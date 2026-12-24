import { PitchDetector } from 'pitchy';
import { freqToMidi } from '../song/model';

export const WINDOW = 2048;
export const HOP = 512;

export interface PitchFrame {
  /** Audio-clock time at the end of the analysis window. */
  time: number;
  freq: number;
  /** Fractional MIDI note number (NaN when not valid). */
  midi: number;
  clarity: number;
  rms: number;
  valid: boolean;
}

export interface PitchOptions {
  noiseFloor: number;
  clarityMin: number;
  minFreq: number;
  maxFreq: number;
}

export const DEFAULT_PITCH: PitchOptions = {
  noiseFloor: 0.006,
  clarityMin: 0.88,
  minFreq: 65, // a little below drop-D low D (73 Hz)
  maxFreq: 1400, // about the 24th fret on the high E
};

/** One second-order low-pass section (RBJ cookbook), with its own state. */
class LowPass {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private b0: number;
  private a1: number;
  private a2: number;
  constructor(sampleRate: number, hz: number, q: number) {
    const w = (2 * Math.PI * hz) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = (1 - Math.cos(w)) / 2 / a0;
    this.a1 = (-2 * Math.cos(w)) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  run(x: number): number {
    const y = this.b0 * (x + 2 * this.x1 + this.x2) - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Above every guitar fundamental (~1.4 kHz), far below the metronome tick (5.4 kHz and up). */
const LOW_PASS_HZ = 2000;
/** Section Qs for an 8th-order Butterworth response. */
const LOW_PASS_Q = [0.5098, 0.6013, 0.9, 2.5629];

/** McLeod pitch detection on a sliding 2048-sample window. */
export class PitchTracker {
  private detector = PitchDetector.forFloat32Array(WINDOW);
  readonly window = new Float32Array(WINDOW);
  opts: PitchOptions;
  private lowPass: LowPass[];

  constructor(
    readonly sampleRate: number,
    opts: Partial<PitchOptions> = {},
  ) {
    this.opts = { ...DEFAULT_PITCH, ...opts };
    this.lowPass = LOW_PASS_Q.map((q) => new LowPass(sampleRate, LOW_PASS_HZ, q));
  }

  private dcX = 0;
  private dcY = 0;
  private filtered = new Float32Array(HOP);

  /**
   * Remove any DC offset (some interfaces and mics add one). One-pole high-pass at ~8 Hz,
   * then a steep low-pass so the app's own metronome tick isn't heard as playing.
   * Returns a reused buffer: copy it if you need to keep it.
   */
  filter(hop: Float32Array): Float32Array {
    if (this.filtered.length !== hop.length) this.filtered = new Float32Array(hop.length);
    const r = 1 - (2 * Math.PI * 8) / this.sampleRate;
    const out = this.filtered;
    let x1 = this.dcX;
    let y1 = this.dcY;
    for (let i = 0; i < hop.length; i++) {
      const y = hop[i] - x1 + r * y1;
      x1 = hop[i];
      y1 = y;
      let v = y;
      for (const lp of this.lowPass) v = lp.run(v);
      out[i] = v;
    }
    this.dcX = x1;
    this.dcY = y1;
    return out;
  }

  /** Filter, slide in one hop of samples, and analyse the window. */
  push(hop: Float32Array, endTime: number): PitchFrame {
    return this.analyze(this.filter(hop), endTime);
  }

  /** Slide in one already-filtered hop and analyse the window. */
  analyze(hop: Float32Array, endTime: number): PitchFrame {
    const w = this.window;
    w.copyWithin(0, hop.length);
    w.set(hop, WINDOW - hop.length);

    let sum = 0;
    for (let i = 0; i < WINDOW; i++) sum += w[i] * w[i];
    const rms = Math.sqrt(sum / WINDOW);
    const frame: PitchFrame = { time: endTime, freq: 0, midi: NaN, clarity: 0, rms, valid: false };
    if (rms < this.opts.noiseFloor) return frame;

    const [freq, clarity] = this.detector.findPitch(w, this.sampleRate);
    frame.freq = freq;
    frame.clarity = clarity;
    if (clarity >= this.opts.clarityMin && freq >= this.opts.minFreq && freq <= this.opts.maxFreq) {
      frame.midi = freqToMidi(freq);
      frame.valid = true;
    }
    return frame;
  }
}
