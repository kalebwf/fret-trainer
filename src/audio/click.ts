/**
 * The metronome tick. It is pitched far above any guitar note (whose fundamentals stop
 * around 1.4 kHz) so the detector's low-pass filter removes it when the phone's own
 * speaker plays it back into the microphone.
 */
const TICK_HZ = 5400;
const ACCENT_HZ = 6600;
const SECONDS = 0.035;

export function renderClick(sampleRate: number, accent: boolean): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(SECONDS * sampleRate));
  const attack = 0.002 * sampleRate;
  const w = (2 * Math.PI * (accent ? ACCENT_HZ : TICK_HZ)) / sampleRate;
  const amp = accent ? 0.9 : 0.55;
  for (let i = 0; i < out.length; i++) {
    // Smooth (raised-cosine) edges: a sharp one would splash energy down into the guitar range.
    const rise = i < attack ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attack) : 1;
    const fall = 0.5 + 0.5 * Math.cos((Math.PI * i) / out.length);
    out[i] = Math.sin(w * i) * rise * fall * fall * fall * amp;
  }
  return out;
}

const cache = new Map<string, AudioBuffer>();

export function playClick(ctx: AudioContext, out: AudioNode, at: number, accent: boolean) {
  const key = `${ctx.sampleRate}:${accent}`;
  let buf = cache.get(key);
  if (!buf) {
    const data = renderClick(ctx.sampleRate, accent);
    buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buf.copyToChannel(data, 0);
    cache.set(key, buf);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(out);
  src.start(at);
}
