import { HOP } from './pitch';

export type HopListener = (samples: Float32Array, endTime: number) => void;

// Collects audio into HOP-sized blocks and posts them with their audio-clock end time.
// Channels are summed, so a guitar on either input of a 2-channel interface is heard.
const WORKLET_SRC = `
class FtCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(${HOP}); this.n = 0; }
  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const len = input[0].length;
    for (let i = 0; i < len; i++) {
      let v = 0;
      for (let c = 0; c < input.length; c++) v += input[c][i];
      this.buf[this.n++] = v;
      if (this.n === ${HOP}) {
        this.port.postMessage({ s: this.buf, t: currentTime + (i + 1) / sampleRate }, [this.buf.buffer]);
        this.buf = new Float32Array(${HOP});
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('ft-capture', FtCapture);
`;

interface IOSAudioSession {
  type: string;
}

/** Owns the AudioContext, the microphone/interface input and the capture worklet. */
export class AudioEngine {
  ctx: AudioContext | null = null;
  /** Anything connected here is analysed (the mic, or demo-mode plucks). */
  capture: AudioWorkletNode | null = null;
  private mic: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private listeners = new Set<HopListener>();
  deviceLabel = '';
  /** Called when the system takes the mic away (a call, Siri, unplugging an interface). */
  onInterrupted: (() => void) | null = null;

  get ready() {
    return !!this.capture;
  }

  /** Must be called from a tap/click (iOS only allows audio after a user gesture). */
  async init(): Promise<AudioContext> {
    if (!this.ctx) {
      const session = (navigator as unknown as { audioSession?: IOSAudioSession }).audioSession;
      if (session) session.type = 'play-and-record';
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }));
      await this.ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      this.capture = new AudioWorkletNode(this.ctx, 'ft-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCountMode: 'max',
      });
      this.capture.port.onmessage = (e: MessageEvent<{ s: Float32Array; t: number }>) => {
        for (const l of this.listeners) l(e.data.s, e.data.t);
      };
      // Keep the node pulled by the graph, silently.
      const sink = this.ctx.createGain();
      sink.gain.value = 0;
      this.capture.connect(sink).connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    return this.ctx;
  }

  /** Start listening to the mic or an audio interface. */
  async startMic(deviceId?: string): Promise<void> {
    const ctx = await this.init();
    this.stopMic();
    // These "voice call" filters wreck a guitar signal, so turn them all off.
    const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    const open = (id?: string) =>
      navigator.mediaDevices.getUserMedia({ audio: { ...raw, deviceId: id ? { exact: id } : undefined } });
    try {
      this.stream = await open(deviceId);
    } catch (err) {
      // The saved input is gone (unplugged, or Safari renamed it): use the default mic.
      const name = (err as { name?: string })?.name;
      if (!deviceId || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw err;
      this.stream = await open();
    }
    const track = this.stream.getAudioTracks()[0];
    this.deviceLabel = track?.label ?? '';
    const lost = () => {
      if (track && this.stream?.getAudioTracks()[0] === track) this.onInterrupted?.();
    };
    track?.addEventListener('ended', lost);
    track?.addEventListener('mute', lost);
    this.mic = ctx.createMediaStreamSource(this.stream);
    this.mic.connect(this.capture!);
  }

  stopMic() {
    this.mic?.disconnect();
    this.mic = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  /** True only while the mic is really delivering sound (iOS can end or mute it at any time). */
  get micActive() {
    const track = this.stream?.getAudioTracks()[0];
    return !!track && track.readyState === 'live' && !track.muted;
  }

  /** Make sure sound is running, restarting the mic if iOS took it away. */
  async ensureMic(deviceId?: string): Promise<void> {
    await this.init();
    if (!this.micActive) await this.startMic(deviceId);
  }

  async listInputs(): Promise<MediaDeviceInfo[]> {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput');
  }

  onHop(l: HopListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  get sampleRate() {
    return this.ctx?.sampleRate ?? 48000;
  }

  now() {
    return this.ctx?.currentTime ?? 0;
  }
}

export const audio = new AudioEngine();
