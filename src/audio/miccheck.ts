export interface MicCheckResult {
  /** Suggested noise gate (RMS), just above the background sound. */
  noiseFloor: number;
  verdict: 'good' | 'quiet' | 'clipping' | 'noisy';
}

const GATE_MIN = 0.0015;
const GATE_MAX = 0.05;

/** Work out the noise gate from a quiet stretch, then judge the playing against it. */
export function assessMic(quietRms: number[], playedRms: number[], playedPeak: number): MicCheckResult {
  const background = percentile(quietRms, 0.95);
  const noiseFloor = Math.min(GATE_MAX, Math.max(GATE_MIN, background * 2));
  const played = percentile(playedRms, 0.9);
  const verdict =
    playedPeak >= 0.98 ? 'clipping' : played < noiseFloor * 4 ? (background * 2 > 0.01 ? 'noisy' : 'quiet') : 'good';
  return { noiseFloor, verdict };
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}
