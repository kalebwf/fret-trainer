/**
 * Finds picking attacks from sudden jumps in loudness, so the same note
 * played twice in a row still counts as two notes.
 */
export class OnsetDetector {
  private history: number[] = [];
  private lastOnset = -Infinity;

  constructor(
    public noiseFloor = 0.006,
    /** How much louder than the recent level a block must be (1.5 ≈ +3.5 dB). Higher misses soft repeats of a ringing note; 1.3 starts inventing notes. */
    public ratio = 1.5,
    /** Minimum gap between attacks, in seconds. */
    public refractory = 0.07,
  ) {}

  /**
   * Feed one block. Returns the attack time (start of the block) or null.
   * `startTime` is the audio-clock time of the block's first sample.
   */
  push(block: Float32Array, startTime: number): number | null {
    let sum = 0;
    for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
    const rms = Math.sqrt(sum / block.length);

    const h = this.history;
    const recent = h.length ? h.reduce((a, b) => a + b, 0) / h.length : 0;
    h.push(rms);
    if (h.length > 3) h.shift();

    if (
      rms > this.noiseFloor * 1.5 &&
      rms > recent * this.ratio + this.noiseFloor * 0.5 &&
      startTime - this.lastOnset >= this.refractory
    ) {
      this.lastOnset = startTime;
      return startTime;
    }
    return null;
  }

  reset() {
    this.history = [];
    this.lastOnset = -Infinity;
  }
}
