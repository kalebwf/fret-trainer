import { audio } from '../audio/input';
import { NoteDetector } from '../audio/detector';
import { pluck } from '../audio/synth';
import { midiToFreq, type Song } from '../song/model';
import { HIT_WINDOWS, guideToneOn, type Settings } from '../storage';
import { Highway } from '../ui/highway';
import { SongClock } from './clock';
import { Engine, type NoteState } from './engine';
import { Metronome } from './metronome';
import { countInBeats, loopRange, type PracticeOptions } from './practice';

export interface SessionResults {
  /** Stopped before the end, so it can't be a best score. */
  partial?: boolean;
  song: Song;
  score: number;
  accuracy: number;
  counts: Engine['counts'];
  maxStreak: number;
  total: number;
  sections: { name: string; accuracy: number | null }[];
  meanDelta: number | null;
  practice: PracticeOptions;
  demo: boolean;
}

/** One play-through of a song: audio in, scoring, drawing. */
export class PlaySession {
  private clock: SongClock;
  private engine: Engine;
  private detector: NoteDetector | null = null;
  private metro: Metronome | null = null;
  private highway: Highway;
  private raf = 0;
  private unsub: (() => void) | null = null;
  private hearing: { midi: number; cents: number; at: number } | null = null;
  private waiting = false;
  private loop: [number, number] | null;
  private startAt: number;
  private endAt: number;
  private lastPass: number | null = null;
  private finished = false;
  private stopped = false;
  private wakeLock: { release(): Promise<void> } | null = null;
  // Demo mode
  private demoNext = 0;
  private demoOut: GainNode | null = null;
  private demoBuffers = new Map<string, AudioBuffer>();
  paused = false;
  private latency: number;

  constructor(
    readonly song: Song,
    readonly settings: Settings,
    readonly practice: PracticeOptions,
    canvas: HTMLCanvasElement,
    private onFinish: (r: SessionResults) => void,
  ) {
    this.clock = new SongClock(() => audio.now());
    this.clock.speed = practice.speed;
    const win = HIT_WINDOWS[settings.hitWindow];
    this.engine = new Engine(song.notes, {
      good: win.good,
      perfect: win.perfect,
      octaveOk: settings.octaveOk,
      waitMode: practice.waitMode,
      detectLag: 0.12,
    });
    this.engine.speed = practice.speed;
    this.highway = new Highway(canvas);
    this.loop = loopRange(song, practice.loopBars);
    this.startAt = this.loop ? this.loop[0] : 0;
    const last = song.notes[song.notes.length - 1];
    this.endAt = Math.max(song.duration, last ? last.time + last.dur : 0) + 0.8;
    if (this.loop) this.engine.skipOutside(this.loop[0], this.loop[1]);
    // Demo plucks go straight into the analyser, so there's no input delay to remove.
    this.latency = settings.demo ? 0 : settings.latency;
  }

  async start() {
    const ctx = await audio.init();
    if (this.settings.demo) {
      audio.stopMic();
      this.demoOut = ctx.createGain();
      this.demoOut.gain.value = 0.7;
      this.demoOut.connect(ctx.destination);
    } else {
      await audio.ensureMic(this.settings.deviceId || undefined);
    }
    if (this.stopped) return; // left the screen while the mic was starting

    this.detector = new NoteDetector(ctx.sampleRate, { noiseFloor: this.settings.noiseFloor });
    this.unsub = audio.onHop((s, t) => this.onAudio(s, t));

    const lead = this.settings.countIn ? countInBeats(this.song, this.startAt) : [];
    this.metro = new Metronome(ctx, this.clock, [...lead, ...this.song.beats], this.song.notes);
    this.metro.clicks = this.settings.metronome;
    this.metro.headphones = this.settings.headphones;
    this.metro.guide = guideToneOn(this.settings);
    const from = lead.length ? lead[0].time - 0.25 : this.startAt - 0.6;
    this.clock.start(from);
    this.metro.reset(from);
    this.demoNext = this.song.notes.findIndex((n) => n.time >= this.startAt);

    try {
      const wl = (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock;
      this.wakeLock = (await wl?.request('screen')) ?? null;
    } catch {
      /* not supported */
    }
    const resize = () => this.highway.resize();
    window.addEventListener('resize', resize);
    this.cleanupResize = () => window.removeEventListener('resize', resize);
    this.loopFrame();
  }

  private cleanupResize = () => {};

  private onAudio(samples: Float32Array, endTime: number) {
    if (!this.detector || this.paused) return;
    const r = this.detector.push(samples, endTime);
    if (!Number.isNaN(r.smoothMidi)) {
      const m = Math.round(r.smoothMidi);
      this.hearing = { midi: m, cents: Math.round((r.smoothMidi - m) * 100), at: performance.now() };
    }
    for (const d of r.detections) {
      const t = this.clock.songAt(d.time - this.latency);
      if (t < this.startAt - 1) continue; // ignore noodling during the count-in
      const res = this.engine.onDetection(t, d.midi);
      if (res.judgement) {
        this.highway.flash(res.judgement.grade, this.song.notes[res.judgement.index].string);
        if (this.waiting) {
          this.waiting = false;
          this.clock.resume();
          this.metro?.reset(this.clock.now());
        }
      } else if (res.wrong) {
        const next = this.song.notes[this.engine.nextPending()];
        if (next) this.highway.flash('wrong', next.string);
      }
    }
  }

  private loopFrame = () => {
    this.raf = requestAnimationFrame(this.loopFrame);
    if (this.paused) return this.render();
    const now = this.clock.now();

    if (this.loop && now >= this.loop[1]) {
      // Loop back around
      if (this.engine.judged) this.lastPass = this.engine.accuracy;
      this.engine.resetRange(this.loop[0], this.loop[1]);
      this.clock.seek(this.loop[0] - 0.3);
      this.metro?.reset(this.loop[0] - 0.3);
      this.demoNext = this.song.notes.findIndex((n) => n.time >= this.loop![0]);
      this.detector?.reset();
    }

    if (this.practice.waitMode && this.clock.running) {
      const i = this.engine.nextPending();
      const n = this.song.notes[i];
      if (n && now >= n.time) {
        this.clock.pause(n.time);
        this.waiting = true;
      }
    }

    for (const j of this.engine.update(now)) this.highway.flash('miss', this.song.notes[j.index].string);
    this.metro?.tick(this.loop ? this.loop[1] : Infinity);
    if (this.demoOut) this.demoTick();

    if (!this.loop && !this.finished && (now >= this.endAt || (this.engine.done && now > this.lastNoteEnd() + 0.6))) {
      this.finish();
      return;
    }
    this.render();
  };

  private lastNoteEnd() {
    const l = this.song.notes[this.song.notes.length - 1];
    return l ? l.time + l.dur : 0;
  }

  private render() {
    const now = this.clock.now();
    const h = this.hearing && performance.now() - this.hearing.at < 250 ? this.hearing : null;
    const section = [...this.song.sections].reverse().find((s) => s.time <= now + 0.05);
    const lead = this.settings.countIn ? this.startAt - now : 0;
    const spb = 60 / this.song.bpm;
    this.highway.draw({
      now,
      zoom: this.settings.zoom,
      notes: this.song.notes,
      state: this.engine.state,
      beats: this.song.beats,
      nextIndex: this.engine.nextPending(),
      hearing: h,
      waiting: this.waiting,
      score: this.engine.score,
      streak: this.engine.streak,
      multiplier: this.engine.multiplier,
      accuracy: this.engine.accuracy,
      judged: this.engine.judged,
      section: section?.name ?? '',
      progress: this.endAt ? Math.max(0, now) / this.endAt : 0,
      speed: this.clock.speed,
      loop: this.loop,
      lastPass: this.lastPass,
      countIn: lead > 0.05 && this.settings.countIn ? Math.min(this.song.beatsPerBar, Math.ceil(lead / spb - 0.05)) : null,
      stringCount: this.song.tuning.length,
    });
  }

  /** Demo mode: pluck each note through the detector, a little humanised. */
  private demoTick() {
    const ctx = audio.ctx!;
    const notes = this.song.notes;
    while (this.demoNext >= 0 && this.demoNext < notes.length) {
      const n = notes[this.demoNext];
      if (this.loop && n.time >= this.loop[1]) break;
      let at: number;
      if (this.practice.waitMode) {
        if (!(this.waiting && this.engine.nextPending() === this.demoNext)) {
          if (!this.clock.running || this.clock.audioAt(n.time) - ctx.currentTime > 0.15) break;
        }
        at = this.waiting ? ctx.currentTime + 0.35 : this.clock.audioAt(n.time);
      } else {
        // Schedule well ahead: buffer sources start sample-accurately even if frames are slow.
        if (!this.clock.running || this.clock.audioAt(n.time) - ctx.currentTime > 0.6) break;
        at = this.clock.audioAt(n.time);
      }
      at += (Math.random() - 0.5) * 0.03;
      this.playPluck(n.midi, n.dur / this.clock.speed, Math.max(ctx.currentTime, at));
      this.demoNext++;
    }
  }

  private playPluck(midi: number, dur: number, at: number) {
    const ctx = audio.ctx!;
    const len = Math.min(2.5, Math.max(0.25, dur + 0.05));
    const key = `${midi}:${len.toFixed(2)}`;
    let buf = this.demoBuffers.get(key);
    if (!buf) {
      const data = pluck(midiToFreq(midi), ctx.sampleRate, len, 0.5, midi);
      const fade = Math.round(ctx.sampleRate * 0.02);
      for (let i = 0; i < fade; i++) data[data.length - 1 - i] *= i / fade; // damp at the end
      buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buf.copyToChannel(data, 0);
      this.demoBuffers.set(key, buf);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(audio.capture!);
    src.connect(this.demoOut!);
    src.start(at);
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.clock.pause();
  }

  /** Must run inside a tap: iOS may need the mic restarted after a call or screen lock. */
  async resume() {
    if (!this.paused) return;
    if (this.settings.demo) await audio.init();
    else await audio.ensureMic(this.settings.deviceId || undefined);
    if (this.stopped) return;
    this.paused = false;
    this.detector?.reset();
    if (!this.waiting) this.clock.resume();
    this.metro?.reset(this.clock.now());
    this.demoNext = this.song.notes.findIndex((n, i) => n.time >= this.clock.now() && this.engine.state[i] === null);
  }

  private finish() {
    this.finished = true;
    const results: SessionResults = {
      song: this.song,
      score: this.engine.score,
      accuracy: this.engine.accuracy,
      counts: { ...this.engine.counts },
      maxStreak: this.engine.maxStreak,
      total: this.song.notes.length,
      sections: this.engine.sectionStats(this.song.sections),
      meanDelta: this.engine.meanDelta(),
      practice: this.practice,
      demo: this.settings.demo,
    };
    this.stop();
    this.onFinish(results);
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.unsub?.();
    this.unsub = null;
    this.metro?.dispose();
    this.demoOut?.disconnect();
    this.cleanupResize();
    this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
  }

  /** Results so far, when the user stops before the end. */
  snapshot(): SessionResults {
    return {
      song: this.song,
      score: this.engine.score,
      accuracy: this.engine.accuracy,
      counts: { ...this.engine.counts },
      maxStreak: this.engine.maxStreak,
      total: this.engine.judged,
      partial: true,
      sections: this.engine.sectionStats(this.song.sections),
      meanDelta: this.engine.meanDelta(),
      practice: this.practice,
      demo: this.settings.demo,
    };
  }

  /** For debugging from the console. */
  get debug(): { now: number; state: NoteState[] } {
    return { now: this.clock.now(), state: this.engine.state };
  }
}
