import { STRING_NAMES, noteName, type Beat, type NoteEvent } from '../song/model';
import type { Grade, NoteState } from '../game/engine';

export const STRING_COLORS = ['#ff5a5f', '#ffb020', '#3fa7ff', '#ff7ad9', '#3ddc84', '#b78cff'];

export interface HighwayView {
  now: number;
  zoom: number;
  notes: NoteEvent[];
  state: NoteState[];
  beats: Beat[];
  nextIndex: number;
  hearing: { midi: number; cents: number } | null;
  waiting: boolean;
  score: number;
  streak: number;
  multiplier: number;
  accuracy: number;
  judged: number;
  section: string;
  progress: number;
  speed: number;
  loop: [number, number] | null;
  lastPass: number | null;
  countIn: number | null;
  stringCount: number;
}

interface Flash {
  text: string;
  color: string;
  lane: number;
  born: number;
}

const HUD_ROW = 52;
/** Space the play-screen buttons take up (four of them, top left). */
const BUTTONS_W = 216;
/** Below this width the score moves to its own row under the buttons. */
const TWO_ROWS_BELOW = 600;
const FOOT_H = 58;

export class Highway {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private flashes: Flash[] = [];
  private hitPulse = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  flash(grade: Grade | 'wrong', lane: number) {
    const map = {
      perfect: ['Perfect', '#5dffa0'],
      good: ['Good', '#9fd4ff'],
      miss: ['Miss', '#ff6b6b'],
      wrong: ['Wrong note', '#ffb36b'],
    } as const;
    const [text, color] = map[grade];
    this.flashes.push({ text, color, lane, born: performance.now() });
    if (grade === 'perfect' || grade === 'good') this.hitPulse = performance.now();
  }

  private laneY(s: number, count: number) {
    const top = this.hudH + 18;
    const bottom = this.h - FOOT_H - 18;
    const gap = (bottom - top) / (count - 1);
    return bottom - s * gap; // lowest string at the bottom, like tab
  }

  draw(v: HighwayView) {
    const { ctx, w, h } = this;
    const n = v.stringCount;
    const hitX = Math.max(70, w * 0.18);
    const xOf = (t: number) => hitX + (t - v.now) * v.zoom;
    const tMin = v.now - hitX / v.zoom;
    const tMax = v.now + (w - hitX) / v.zoom;
    const laneGap = Math.abs(this.laneY(1, n) - this.laneY(0, n));
    const nowMs = performance.now();

    // Background
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#11131a');
    g.addColorStop(1, '#1a1d27');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Loop region
    if (v.loop) {
      const a = Math.max(0, xOf(v.loop[0]));
      const b = Math.min(w, xOf(v.loop[1]));
      if (b > a) {
        ctx.fillStyle = 'rgba(120,160,255,0.07)';
        ctx.fillRect(a, this.hudH, b - a, h - this.hudH - FOOT_H);
      }
    }

    // Beat lines
    let bar = 0;
    for (const b of v.beats) {
      if (b.downbeat && b.time >= 0) bar++;
      if (b.time < tMin || b.time > tMax) continue;
      const x = xOf(b.time);
      ctx.strokeStyle = b.downbeat ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.07)';
      ctx.lineWidth = b.downbeat ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, this.hudH + 6);
      ctx.lineTo(x, h - FOOT_H - 6);
      ctx.stroke();
      if (b.downbeat && b.time >= 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillText(String(bar), x + 4, this.hudH + 16);
      }
    }

    // Strings
    for (let s = 0; s < n; s++) {
      const y = this.laneY(s, n);
      ctx.strokeStyle = STRING_COLORS[s % 6] + '66';
      ctx.lineWidth = 1 + (n - 1 - s) * 0.45;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.fillStyle = STRING_COLORS[s % 6];
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(n === 6 ? STRING_NAMES[s] : String(s + 1), 8, y);
    }

    // Hit line. It swells on every beat, so you can keep time with the click turned off.
    let beat = 0;
    for (const b of v.beats) {
      const since = v.now - b.time;
      if (since < 0) break;
      if (since < 0.18) beat = (1 - since / 0.18) * (b.downbeat ? 1 : 0.55);
    }
    if (beat > 0) {
      ctx.fillStyle = `rgba(127,211,255,${beat * 0.3})`;
      ctx.fillRect(hitX - 14, this.hudH + 4, 28, h - this.hudH - FOOT_H - 8);
    }
    const pulse = Math.max(0, 1 - (nowMs - this.hitPulse) / 250);
    ctx.strokeStyle = `rgba(255,255,255,${0.55 + pulse * 0.45})`;
    ctx.lineWidth = 3 + pulse * 3;
    ctx.shadowColor = '#7fd3ff';
    ctx.shadowBlur = 12 + pulse * 18;
    ctx.beginPath();
    ctx.moveTo(hitX, this.hudH + 4);
    ctx.lineTo(hitX, h - FOOT_H - 4);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Notes
    const gemH = Math.min(34, laneGap * 0.78);
    const gemW = Math.max(30, gemH * 1.15);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < v.notes.length; i++) {
      const note = v.notes[i];
      if (note.time + note.dur < tMin) continue;
      if (note.time > tMax) break;
      const st = v.state[i];
      const x = xOf(note.time);
      const y = this.laneY(note.string, n);
      const col = STRING_COLORS[note.string % 6];
      ctx.globalAlpha = st === 'skip' ? 0.25 : 1;
      if (st === 'perfect' || st === 'good') {
        // Played: a quick burst at the hit line, then gone.
        if (x < hitX - 60) continue;
        ctx.globalAlpha = Math.max(0, 0.6 - (hitX - x) / 100);
        roundRect(ctx, x - gemW / 2, y - gemH / 2, gemW, gemH, 8);
        ctx.fillStyle = '#5dffa0';
        ctx.fill();
        ctx.globalAlpha = 1;
        continue;
      }
      // Sustain tail
      if (note.dur > 0.3) {
        ctx.fillStyle = col + (st === 'miss' ? '22' : '55');
        ctx.fillRect(x, y - gemH * 0.14, note.dur * v.zoom, gemH * 0.28);
      }
      roundRect(ctx, x - gemW / 2, y - gemH / 2, gemW, gemH, 8);
      if (st === 'miss') {
        ctx.fillStyle = '#3a3d47';
        ctx.fill();
        ctx.strokeStyle = '#ff6b6b';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = col;
        ctx.fill();
        if (i === v.nextIndex) {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 3;
          ctx.stroke();
        }
      }
      ctx.fillStyle = st === 'miss' ? '#aaa' : '#0d0f14';
      ctx.font = `bold ${Math.round(gemH * 0.55)}px system-ui, sans-serif`;
      ctx.fillText(String(note.fret), x, y + 1);
    }
    ctx.globalAlpha = 1;

    // Judgement pop-ups
    this.flashes = this.flashes.filter((f) => nowMs - f.born < 700);
    for (const f of this.flashes) {
      const age = (nowMs - f.born) / 700;
      ctx.globalAlpha = 1 - age;
      ctx.fillStyle = f.color;
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText(f.text, hitX, this.laneY(f.lane, n) - gemH * 0.7 - age * 22);
    }
    ctx.globalAlpha = 1;

    this.drawHud(v);
    this.drawFooter(v, hitX);

    if (v.countIn !== null) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, this.hudH, w, h - this.hudH - FOOT_H);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 96px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(v.countIn), w / 2, h / 2);
    }
  }

  private get hudH() {
    return this.w < TWO_ROWS_BELOW ? HUD_ROW + 40 : HUD_ROW;
  }

  private drawHud(v: HighwayView) {
    const { ctx, w } = this;
    ctx.fillStyle = '#0b0c11';
    ctx.fillRect(0, 0, w, this.hudH);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, this.hudH - 4, w, 4);
    ctx.fillStyle = '#7fd3ff';
    ctx.fillRect(0, this.hudH - 4, w * Math.min(1, Math.max(0, v.progress)), 4);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    const twoRows = this.hudH > HUD_ROW;
    const left = twoRows ? 16 : BUTTONS_W;
    const y = twoRows ? HUD_ROW + 16 : 24;
    ctx.fillText(v.score.toLocaleString(), left, y);
    const sw = ctx.measureText(v.score.toLocaleString()).width;
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillStyle = ['#fff', '#fff', '#7fd3ff', '#ffb020', '#ff7ad9'][v.multiplier];
    ctx.fillText(`×${v.multiplier}`, left + sw + 12, y + 1);

    ctx.font = '14px system-ui, sans-serif';
    ctx.fillStyle = '#c9cdd8';
    const bits = [
      `Streak ${v.streak}`,
      v.judged ? `${Math.round(v.accuracy * 100)}%` : '—',
      v.speed !== 1 ? `${Math.round(v.speed * 100)}% speed` : '',
      v.lastPass !== null ? `Last loop ${Math.round(v.lastPass * 100)}%` : '',
    ].filter(Boolean);
    ctx.textAlign = 'right';
    const stats = bits.join('   ·   ');
    ctx.fillText(stats, w - 16, y + 1);
    const statsW = ctx.measureText(stats).width;
    const scoreRight = left + sw + 40;
    // Only show the section name when it fits between the score and the stats.
    if (v.section && ctx.measureText(v.section).width < w - 32 - statsW - scoreRight - 24) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8b90a0';
      ctx.fillText(v.section, (scoreRight + (w - 16 - statsW)) / 2, y + 1);
    }
  }

  private drawFooter(v: HighwayView, hitX: number) {
    const { ctx, w, h } = this;
    const y = h - FOOT_H / 2;
    ctx.fillStyle = '#0b0c11';
    ctx.fillRect(0, h - FOOT_H, w, FOOT_H);
    ctx.textBaseline = 'middle';

    // What the app is hearing
    const next = v.notes[v.nextIndex];
    ctx.textAlign = 'left';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = '#8b90a0';
    ctx.fillText('Hearing', 16, y - 10);
    if (v.hearing) {
      const match = next && Math.round(v.hearing.midi) === next.midi;
      ctx.fillStyle = match ? '#5dffa0' : '#fff';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(noteName(v.hearing.midi), 16, y + 10);
      const nw = ctx.measureText(noteName(v.hearing.midi)).width;
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillStyle = Math.abs(v.hearing.cents) <= 15 ? '#5dffa0' : '#ffb020';
      ctx.fillText(`${v.hearing.cents >= 0 ? '+' : ''}${v.hearing.cents}¢`, 16 + nw + 6, y + 11);
    } else {
      ctx.fillStyle = '#555a68';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText('—', 16, y + 10);
    }

    // Next note to play
    if (next) {
      const sName = v.stringCount === 6 ? STRING_NAMES[next.string] : `string ${next.string + 1}`;
      ctx.textAlign = 'center';
      ctx.font = v.waiting ? 'bold 18px system-ui, sans-serif' : '15px system-ui, sans-serif';
      ctx.fillStyle = v.waiting ? '#ffd166' : '#c9cdd8';
      const label = `${v.waiting ? 'Waiting for ' : 'Next: '}${noteName(next.midi)}  —  ${sName} string, fret ${next.fret}`;
      ctx.fillText(label, Math.max(w / 2, hitX + 150), y);
    } else {
      ctx.textAlign = 'center';
      ctx.font = '15px system-ui, sans-serif';
      ctx.fillStyle = '#8b90a0';
      ctx.fillText('Finished!', w / 2, y);
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
