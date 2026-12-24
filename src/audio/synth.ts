/**
 * Karplus-Strong plucked string, with an all-pass filter for exact tuning.
 * Used by the unit tests and by demo mode (the app playing the part itself).
 */
export function pluck(freq: number, sampleRate: number, seconds: number, amp = 0.5, seed = 1): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  const period = sampleRate / freq;
  // Loop delay = n − 0.5 (the average reads one older and one newer sample) + frac (all-pass).
  let n = Math.floor(period + 0.5);
  let frac = period + 0.5 - n;
  if (frac < 0.1) {
    n -= 1;
    frac += 1;
  }
  const c = (1 - frac) / (1 + frac);
  const line = new Float32Array(n);
  const rand = mulberry32(seed);
  for (let i = 0; i < n; i++) line[i] = rand() * 2 - 1;
  // A real string has no DC offset: centre the burst on zero.
  let mean = 0;
  for (let i = 0; i < n; i++) mean += line[i];
  mean /= n;
  for (let i = 0; i < n; i++) line[i] -= mean;
  // Soften the initial burst a little (pick closer to the neck).
  for (let k = 0; k < 2; k++) for (let i = 1; i < n; i++) line[i] = 0.5 * (line[i] + line[i - 1]);
  const decay = Math.pow(0.001, 1 / (Math.max(1.2, 3.5 - freq / 400) * freq)); // per-period loss → ~T60
  let idx = 0;
  let apX = 0;
  let apY = 0;
  for (let i = 0; i < out.length; i++) {
    const cur = line[idx];
    const nxt = line[(idx + 1) % n];
    out[i] = cur * amp;
    const avg = 0.5 * (cur + nxt) * decay;
    const y = c * avg + apX - c * apY; // first-order all-pass
    apX = avg;
    apY = y;
    line[idx] = y;
    idx = (idx + 1) % n;
  }
  // 3 ms fade-in so the attack isn't a click.
  const fade = Math.min(out.length, Math.round(sampleRate * 0.003));
  for (let i = 0; i < fade; i++) out[i] *= i / fade;
  return out;
}

/** Mix plucks into one buffer. Each event: start time (s), frequency, length (s). */
export function renderPerformance(
  events: { time: number; freq: number; dur: number; amp?: number }[],
  sampleRate: number,
  seconds: number,
): Float32Array {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  events.forEach((e, k) => {
    const p = pluck(e.freq, sampleRate, e.dur, e.amp ?? 0.5, k + 1);
    const start = Math.round(e.time * sampleRate);
    // Damp whatever was ringing: the new pluck replaces it on that string.
    for (let i = 0; i < p.length && start + i < out.length; i++) out[start + i] += p[i];
  });
  return out;
}

/** Small, well-behaved seeded random generator (0…1). */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
