/**
 * Maps the audio clock (seconds, always running) to song time (seconds at 100% speed).
 * Supports slow-down, pausing (wait mode, pause menu) and jumping (loops).
 */
export class SongClock {
  private pos = 0;
  private anchor = 0;
  running = false;
  speed = 1;

  constructor(private readonly audioNow: () => number) {}

  now(): number {
    return this.songAt(this.audioNow());
  }

  /** Song time at a given audio-clock time (uses the current speed and anchor). */
  songAt(audioTime: number): number {
    return this.running ? this.pos + (audioTime - this.anchor) * this.speed : this.pos;
  }

  /** Audio-clock time at which the song will reach `songTime` (if it keeps running). */
  audioAt(songTime: number): number {
    return this.anchor + (songTime - this.pos) / this.speed;
  }

  start(at: number) {
    this.pos = at;
    this.anchor = this.audioNow();
    this.running = true;
  }

  pause(at?: number) {
    this.pos = at ?? this.now();
    this.running = false;
  }

  resume() {
    if (this.running) return;
    this.anchor = this.audioNow();
    this.running = true;
  }

  seek(t: number) {
    this.pos = t;
    this.anchor = this.audioNow();
  }

  setSpeed(s: number) {
    const t = this.now();
    this.speed = s;
    this.pos = t;
    this.anchor = this.audioNow();
  }
}
