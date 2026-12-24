import { STANDARD_TUNING, makeBeats, type NoteEvent, type Section, type Song } from './model';

const STRING_INDEX: Record<string, number> = { E: 0, A: 1, D: 2, G: 3, B: 4, e: 5 };

/**
 * Tiny tab language. Tokens, separated by spaces or newlines:
 *   A3      string A, fret 3, default length
 *   e0:2    string e, fret 0, two beats
 *   r:1     rest for one beat
 *   [Name]  start a new section
 *   |       bar line (ignored, for readability)
 */
export function fromTab(
  meta: { id: string; title: string; difficulty: number; description: string; bpm: number; beat?: number },
  tab: string,
): Song {
  const spb = 60 / meta.bpm;
  const defBeats = meta.beat ?? 1;
  const notes: NoteEvent[] = [];
  const sections: Section[] = [];
  let t = 0;
  for (const tok of tab.split(/\s+/).filter(Boolean)) {
    if (tok === '|') continue;
    const sec = tok.match(/^\[(.+)\]$/);
    if (sec) {
      sections.push({ name: sec[1].replace(/_/g, ' '), time: t * spb });
      continue;
    }
    const m = tok.match(/^([EADGBer])(\d*)(?::([\d.]+))?$/);
    if (!m) throw new Error(`Bad tab token "${tok}" in ${meta.title}`);
    const beats = m[3] ? parseFloat(m[3]) : defBeats;
    if (m[1] !== 'r') {
      const s = STRING_INDEX[m[1]];
      const fret = parseInt(m[2], 10);
      notes.push({ time: t * spb, dur: beats * spb * 0.9, midi: STANDARD_TUNING[s] + fret, string: s, fret });
    }
    t += beats;
  }
  const duration = Math.ceil(t / 4) * 4 * spb;
  return {
    id: meta.id,
    title: meta.title,
    description: meta.description,
    difficulty: meta.difficulty,
    source: 'exercise',
    bpm: meta.bpm,
    beatsPerBar: 4,
    tuning: STANDARD_TUNING,
    notes,
    beats: makeBeats(meta.bpm, 4, duration),
    sections,
    duration,
  };
}

export const EXERCISES: Song[] = [
  fromTab(
    { id: 'ex-open-strings', title: 'Open Strings', difficulty: 1, bpm: 70,
      description: 'Pick each open string twice, low to high and back. Learn which lane is which string.' },
    `[Low_to_high] E0 E0 A0 A0 | D0 D0 G0 G0 | B0 B0 e0 e0
     [High_to_low] e0 e0 B0 B0 | G0 G0 D0 D0 | A0 A0 E0:2`,
  ),
  fromTab(
    { id: 'ex-first-frets', title: 'First Frets', difficulty: 1, bpm: 70,
      description: 'Frets 0, 1 and 3 on the top two strings. One finger per fret.' },
    `[High_E] e0 e1 e3 e1 | e0 e1 e3:2
     [B_string] B0 B1 B3 B1 | B0 B1 B3:2
     [Both] B1 B3 e0 e1 | e3 e1 e0 B3 | B1:4`,
  ),
  fromTab(
    { id: 'ex-chromatic', title: 'Chromatic 1-2-3-4', difficulty: 2, bpm: 70, beat: 0.5,
      description: 'Frets 1-2-3-4 on every string, then back down. The classic finger warm-up.' },
    `[Up] E1 E2 E3 E4 A1 A2 A3 A4 | D1 D2 D3 D4 G1 G2 G3 G4 | B1 B2 B3 B4 e1 e2 e3 e4
     [Down] e4 e3 e2 e1 B4 B3 B2 B1 | G4 G3 G2 G1 D4 D3 D2 D1 | A4 A3 A2 A1 E4 E3 E2 E1:2.5`,
  ),
  fromTab(
    { id: 'ex-em-pent', title: 'E Minor Pentatonic (open)', difficulty: 2, bpm: 80,
      description: 'The most useful scale in rock and blues, in open position.' },
    `[Up] E0 E3 A0 A2 | D0 D2 G0 G2 | B0 B3 e0 e3:2
     [Down] e0 B3 B0 G2 | G0 D2 D0 A2 | A0 E3 E0:2`,
  ),
  fromTab(
    { id: 'ex-c-major', title: 'C Major Scale (open)', difficulty: 2, bpm: 75,
      description: 'Do-re-mi in open position: C D E F G A B C.' },
    `[Up] A3 D0 D2 D3 | G0 G2 B0 B1:2 r:1
     [Down] B1 B0 G2 G0 | D3 D2 D0 A3:2 r:2`,
  ),
  fromTab(
    { id: 'ex-ode-to-joy', title: 'Ode to Joy', difficulty: 2, bpm: 90,
      description: 'Beethoven\'s melody (public domain) on the top two strings.' },
    `[Phrase_1] e0 e0 e1 e3 | e3 e1 e0 B3 | B1 B1 B3 e0 | e0:1.5 B3:0.5 B3:2
     [Phrase_2] e0 e0 e1 e3 | e3 e1 e0 B3 | B1 B1 B3 e0 | B3:1.5 B1:0.5 B1:2`,
  ),
  fromTab(
    { id: 'ex-am-pent', title: 'A Minor Pentatonic Box 1', difficulty: 3, bpm: 90, beat: 0.5,
      description: 'The 5th-fret box shape. Keep your first finger on fret 5, pinky on 8.' },
    `[Up] E5 E8 A5 A7 D5 D7 G5 G7 | B5 B8 e5 e8:2 r:1
     [Down] e8 e5 B8 B5 G7 G5 D7 D5 | A7 A5 E8 E5:2 r:1`,
  ),
  fromTab(
    { id: 'ex-low-chug', title: 'Low String Chug', difficulty: 3, bpm: 100, beat: 0.5,
      description: 'An original riff on the low strings. Palm-mute the open notes if you like.' },
    `[Riff_on_E] E0 E0 E3 E0 E5 E0 E3 E2 | E0 E0 E3 E0 E5 E0 E3 E2
     [Riff_on_A] A0 A0 A3 A0 A5 A0 A3 A2 | A0 A0 A3 A0 A5 A3 E5:1`,
  ),
  fromTab(
    { id: 'ex-pent-lick', title: 'Pentatonic Lick', difficulty: 4, bpm: 95, beat: 0.5,
      description: 'An original A minor lick that walks down box 1 and resolves on the root.' },
    `[Lick] e8 e5 B8 B5 e8 e5 B8 B5 | G7 G5 D7:1 G5 G7 B5:1
     [Answer] B8 B5 G7 G5 D7 D5 A7 A5 | D7 A7 A5:1 E5:2`,
  ),
  fromTab(
    { id: 'ex-alt-picking', title: 'Alternate Picking Sprint', difficulty: 4, bpm: 110, beat: 0.5,
      description: 'Down-up-down-up on every note. Start slow with the speed slider.' },
    `[G_string] G5 G7 G9 G7 G5 G7 G9 G7 | G5 G7 G9 G7 G5:2
     [B_string] B5 B7 B8 B7 B5 B7 B8 B7 | B5 B7 B8 B7 B5:2
     [Across] G7 B5 B7 B8 B7 B5 G7 G5 | G7 B5 B8 e5 e7:2`,
  ),
  fromTab(
    { id: 'ex-legato', title: 'Legato Rolls', difficulty: 5, bpm: 90, beat: 0.5,
      description: 'Pick the first note, hammer on and pull off the rest. Tests legato detection.' },
    `[Hammer_ons] e5 e7 e8 e7 e5 e7 e8 e10 | e8 e7 e5 e7 e8:2
     [Pull_offs] B8 B6 B5 B6 B8 B6 B5 B3 | B5 B6 B8 e5 e5:2`,
  ),
];
