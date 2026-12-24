import { Midi } from '@tonejs/midi';
import { assignFingering } from './fingering';
import { STANDARD_TUNING, monophonic, uid, type Beat, type NoteEvent, type Section, type Song } from './model';

export interface ImportCandidate {
  name: string;
  detail: string;
  noteCount: number;
  /** Higher = more likely the guitar part. */
  rank: number;
  build(): Song;
}

const GUITAR_PROGRAMS = new Set([24, 25, 26, 27, 28, 29, 30, 31]);

export function parseMidi(bytes: Uint8Array, fileName: string): ImportCandidate[] {
  const midi = new Midi(bytes);
  const header = midi.header;
  const title = midi.name?.trim() || fileName.replace(/\.(mid|midi)$/i, '');
  const bpm = Math.round(header.tempos[0]?.bpm ?? 120);
  const beats = midiBeats(midi);
  const sections: Section[] = header.meta
    .filter((m) => m.type === 'marker' && m.text.trim())
    .map((m) => ({ name: m.text.trim(), time: header.ticksToSeconds(m.ticks) }));
  const ts = header.timeSignatures[0]?.timeSignature ?? [4, 4];

  return midi.tracks
    .map((track, ti) => {
      if (!track.notes.length || track.instrument.percussion) return null;
      const program = track.instrument.number;
      const isGuitar = GUITAR_PROGRAMS.has(program);
      const name = track.name?.trim() || track.instrument.name || `Track ${ti + 1}`;
      const cand: ImportCandidate = {
        name,
        detail: `${track.instrument.name || 'instrument'} · ${track.notes.length} notes`,
        noteCount: track.notes.length,
        rank: (isGuitar ? 1000 : 0) + (/guit|gtr|lead|riff/i.test(name) ? 500 : 0) + track.notes.length / 1000,
        build: () => {
          const raw: NoteEvent[] = track.notes.map((n) => ({
            time: n.time,
            dur: n.duration,
            midi: n.midi,
            string: 0,
            fret: 0,
          }));
          const notes = monophonic(raw);
          const fing = assignFingering(notes.map((n) => n.midi), STANDARD_TUNING);
          notes.forEach((n, i) => {
            n.string = fing[i].string;
            n.fret = fing[i].fret;
            n.midi = STANDARD_TUNING[n.string] + n.fret; // after any octave shift into range
          });
          const last = notes[notes.length - 1];
          const end = Math.max(midi.duration, last ? last.time + last.dur : 0);
          return {
            id: uid(),
            title: midi.tracks.filter((t) => t.notes.length).length > 1 ? `${title} — ${name}` : title,
            source: 'midi',
            bpm,
            beatsPerBar: ts[0],
            tuning: STANDARD_TUNING,
            notes,
            beats: beats.filter((b) => b.time <= end + 2),
            sections,
            duration: end,
          } satisfies Song;
        },
      };
      return cand;
    })
    .filter((c): c is ImportCandidate => !!c)
    .sort((a, b) => b.rank - a.rank);
}

/** Beat grid from the MIDI tempo map and time signatures. */
function midiBeats(midi: Midi): Beat[] {
  const h = midi.header;
  const sigs = h.timeSignatures.length ? [...h.timeSignatures].sort((a, b) => a.ticks - b.ticks) : [{ ticks: 0, timeSignature: [4, 4] }];
  const endTick = Math.max(midi.durationTicks, h.ppq);
  const out: Beat[] = [];
  let tick = 0;
  let si = 0;
  let beatInBar = 0;
  while (tick <= endTick + h.ppq * 4) {
    while (si + 1 < sigs.length && sigs[si + 1].ticks <= tick) {
      si++;
      beatInBar = 0;
    }
    const [num, den] = sigs[si].timeSignature;
    out.push({ time: h.ticksToSeconds(tick), downbeat: beatInBar === 0 });
    beatInBar = (beatInBar + 1) % num;
    tick += (h.ppq * 4) / den;
    if (out.length > 20000) break;
  }
  return out;
}
