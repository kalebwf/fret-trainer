/**
 * The metronome click: a woody "clack" made of stacked tones plus a little noise-like grit.
 *
 * On the phone's speaker every part of it sits above the detector's 2 kHz low-pass, so the mic
 * doesn't mistake it for playing. The tones are evenly spaced, which the ear hears as a deeper
 * sound at the spacing itself (600 Hz), giving it body without putting real energy down there.
 * With headphones the mic can't hear it, so it gets real low end as well.
 */
interface Voice {
  hz: number;
  level: number;
  /** Time constant of the decay, in seconds. */
  decay: number;
}

const SECONDS = 0.11;
const PEAK = { accent: 0.95, normal: 0.7 };

function voices(accent: boolean, headphones: boolean): Voice[] {
  const base = accent ? 3600 : 3000;
  const step = accent ? 720 : 600;
  const v: Voice[] = [
    { hz: base, level: 1, decay: 0.024 },
    { hz: base + step, level: 0.85, decay: 0.02 },
    { hz: base + 2 * step, level: 0.6, decay: 0.014 },
    { hz: base + 3 * step, level: 0.4, decay: 0.009 },
    // Off-grid partials: the short, gritty knock at the front.
    { hz: base * 1.93, level: 0.35, decay: 0.005 },
    { hz: base * 2.37, level: 0.3, decay: 0.004 },
  ];
  if (headphones) {
    v.push({ hz: accent ? 1000 : 800, level: 1.8, decay: 0.022 }, { hz: accent ? 250 : 200, level: 1.6, decay: 0.028 });
  }
  return v;
}

export function renderClick(sampleRate: number, accent: boolean, headphones = false): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(SECONDS * sampleRate));
  const attack = 0.0025 * sampleRate;
  const release = 0.02 * sampleRate;
  const vs = voices(accent, headphones);
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    let x = 0;
    for (const v of vs) x += v.level * Math.exp(-t / v.decay) * Math.sin(2 * Math.PI * v.hz * t);
    // Smooth edges: sharp ones would splash energy down into the guitar's range.
    if (i < attack) x *= 0.5 - 0.5 * Math.cos((Math.PI * i) / attack);
    const left = out.length - 1 - i;
    if (left < release) x *= 0.5 - 0.5 * Math.cos((Math.PI * left) / release);
    out[i] = x;
    peak = Math.max(peak, Math.abs(x));
  }
  const gain = (accent ? PEAK.accent : PEAK.normal) / peak;
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return out;
}

const cache = new Map<string, AudioBuffer>();

export function playClick(ctx: AudioContext, out: AudioNode, at: number, accent: boolean, headphones: boolean) {
  const key = `${ctx.sampleRate}:${accent}:${headphones}`;
  let buf = cache.get(key);
  if (!buf) {
    const data = renderClick(ctx.sampleRate, accent, headphones);
    buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buf.copyToChannel(data, 0);
    cache.set(key, buf);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(out);
  src.start(at);
}
