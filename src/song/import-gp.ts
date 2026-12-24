import type { ImportCandidate } from './import-midi';
import { monophonic, uid, type Beat, type NoteEvent, type Section, type Song } from './model';

type AlphaTab = typeof import('@coderline/alphatab');
type Score = ReturnType<AlphaTab['importer']['ScoreLoader']['loadScoreFromBytes']>;
type MasterBar = Score['masterBars'][number];

const QUARTER = 960; // alphaTab ticks per quarter note

/** Read a Guitar Pro file (.gp3/.gp4/.gp5/.gpx/.gp) and list its guitar-like tracks. */
export async function parseGuitarPro(bytes: Uint8Array, fileName: string): Promise<ImportCandidate[]> {
  const at = await import('@coderline/alphatab');
  const settings = new at.Settings();
  const score = at.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  return candidatesFromScore(score, fileName);
}

export function candidatesFromScore(score: Score, fileName: string): ImportCandidate[] {
  const title = score.title?.trim() || fileName.replace(/\.[^.]+$/, '');
  const order = playbackOrder(score.masterBars);
  const timing = barTiming(score, order);

  const out: ImportCandidate[] = [];
  for (const track of score.tracks) {
    const staff = track.staves.find((s) => s.isStringed && !s.isPercussion && s.tuning.length > 0);
    if (!staff) continue;
    let count = 0;
    staff.bars.forEach((b) => b.voices.forEach((v) => v.beats.forEach((bt) => (count += bt.notes.length))));
    if (!count) continue;
    const strings = staff.tuning.length;
    const name = track.name?.trim() || `Track ${track.index + 1}`;
    out.push({
      name,
      detail: `${strings}-string${staff.capo ? `, capo ${staff.capo}` : ''} · ${count} notes`,
      noteCount: count,
      rank: (strings === 6 ? 1000 : strings === 7 ? 800 : 0) + (/guit|gtr|lead|riff/i.test(name) ? 500 : 0) + count / 1000,
      build: () => buildSong(score, staff, order, timing, title, name),
    });
  }
  return out.sort((a, b) => b.rank - a.rank);
}

type Staff = Score['tracks'][number]['staves'][number];

function buildSong(
  score: Score,
  staff: Staff,
  order: number[],
  timing: { start: number; ticksToSec: (tick: number) => number }[],
  title: string,
  trackName: string,
): Song {
  // alphaTab lists tuning from the highest string; we want lowest first. Capo raises every string.
  const tuning = [...staff.tuning].reverse().map((m) => m + staff.capo);
  const notes: NoteEvent[] = [];
  const lastOnString = new Map<number, NoteEvent>();

  order.forEach((barIndex, k) => {
    const bar = staff.bars[barIndex];
    if (!bar) return;
    const t = timing[k];
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        if (beat.isRest || !beat.notes.length || beat.graceType !== 0) continue;
        const start = t.start + t.ticksToSec(beat.playbackStart);
        const dur = t.ticksToSec(beat.playbackStart + beat.playbackDuration) - t.ticksToSec(beat.playbackStart);
        for (const note of beat.notes) {
          if (note.isDead || !note.isStringed) continue;
          const s = note.string - 1; // alphaTab: 1 = lowest string
          if (s < 0 || s >= tuning.length) continue;
          if (note.isTieDestination) {
            const prev = lastOnString.get(s);
            if (prev) prev.dur = start + dur - prev.time;
            continue;
          }
          const ev: NoteEvent = { time: start, dur, midi: tuning[s] + note.fret, string: s, fret: note.fret };
          notes.push(ev);
          lastOnString.set(s, ev);
        }
      }
    }
  });

  const beats: Beat[] = [];
  const sections: Section[] = [];
  order.forEach((barIndex, k) => {
    const mb = score.masterBars[barIndex];
    const t = timing[k];
    const beatTicks = (QUARTER * 4) / mb.timeSignatureDenominator;
    for (let i = 0; i < mb.timeSignatureNumerator; i++) {
      beats.push({ time: t.start + t.ticksToSec(i * beatTicks), downbeat: i === 0 });
    }
    if (mb.section) {
      const name = (mb.section.text || mb.section.marker || '').trim();
      if (name) sections.push({ name, time: t.start });
    }
  });

  const lastK = order.length - 1;
  const lastMb = score.masterBars[order[lastK]];
  const duration = lastK >= 0 ? timing[lastK].start + timing[lastK].ticksToSec(lastMb.calculateDuration()) : 0;
  const first = score.masterBars[0];

  return {
    id: uid(),
    title: score.tracks.length > 1 ? `${title} — ${trackName}` : title,
    artist: score.artist || undefined,
    source: 'gp',
    bpm: Math.round(score.tempo || 120),
    beatsPerBar: first?.timeSignatureNumerator ?? 4,
    tuning,
    notes: monophonic(notes),
    beats,
    sections,
    duration,
  };
}

/** Expand repeats and alternate endings into the order the bars are actually played. */
export function playbackOrder(bars: MasterBar[]): number[] {
  const order: number[] = [];
  const played = new Map<number, number>(); // repeat-end bar → times played so far
  let repeatStart = 0;
  let pass = 1;
  let prevHadEnding = false;
  let i = 0;
  while (i < bars.length && order.length < 50000) {
    const mb = bars[i];
    if (mb.isRepeatStart) {
      if (i !== repeatStart) pass = 1;
      repeatStart = i;
    }
    if (!mb.alternateEndings && prevHadEnding) pass = 1; // just left the 1st/2nd-ending brackets
    if (mb.alternateEndings && !(mb.alternateEndings & (1 << (pass - 1)))) {
      prevHadEnding = true;
      i++;
      continue;
    }
    prevHadEnding = !!mb.alternateEndings;
    order.push(i);
    if (mb.isRepeatEnd && mb.repeatCount > 1) {
      const times = played.get(i) ?? 1;
      if (times < mb.repeatCount) {
        played.set(i, times + 1);
        pass = times + 1;
        prevHadEnding = false;
        i = repeatStart;
        continue;
      }
      played.delete(i);
      if (!mb.alternateEndings) {
        repeatStart = i + 1;
        pass = 1;
      }
    }
    i++;
  }
  return order;
}

/** Start time of each played bar, with tempo changes applied. */
function barTiming(score: Score, order: number[]) {
  let tempo = score.tempo || 120;
  let clock = 0;
  return order.map((barIndex) => {
    const mb = score.masterBars[barIndex];
    const barTicks = mb.calculateDuration();
    const fullTicks = (QUARTER * 4 * mb.timeSignatureNumerator) / mb.timeSignatureDenominator;
    // Tempo segments within the bar: [tick, bpm]
    const segs: [number, number][] = [[0, tempo]];
    for (const a of [...mb.tempoAutomations].sort((x, y) => x.ratioPosition - y.ratioPosition)) {
      const tick = Math.max(0, Math.min(barTicks, a.ratioPosition * fullTicks));
      if (tick === 0) segs[0][1] = a.value;
      else segs.push([tick, a.value]);
    }
    tempo = segs[segs.length - 1][1];
    const ticksToSec = (tick: number) => {
      let s = 0;
      for (let k = 0; k < segs.length; k++) {
        const from = segs[k][0];
        const to = Math.min(tick, segs[k + 1]?.[0] ?? Infinity);
        if (to <= from) break;
        s += ((to - from) / QUARTER) * (60 / segs[k][1]);
      }
      return s;
    };
    const start = clock;
    clock += ticksToSec(barTicks);
    return { start, ticksToSec };
  });
}
