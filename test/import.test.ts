import * as at from '@coderline/alphatab';
import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { parseGuitarPro } from '../src/song/import-gp';
import { parseMidi } from '../src/song/import-midi';
import { STANDARD_TUNING } from '../src/song/model';

describe('MIDI import', () => {
  function makeMidi() {
    const m = new Midi();
    m.header.setTempo(100);
    const piano = m.addTrack();
    piano.name = 'Piano';
    piano.instrument.number = 0;
    [60, 64, 67].forEach((n) => piano.addNote({ midi: n, time: 0, duration: 1 })); // a chord
    const gtr = m.addTrack();
    gtr.name = 'Lead';
    gtr.instrument.number = 29; // overdriven guitar
    const riff = [52, 55, 57, 55, 52, 50, 52];
    riff.forEach((n, i) => gtr.addNote({ midi: n, time: i * 0.3, duration: 0.25 }));
    gtr.addNote({ midi: 64, time: 3, duration: 0.5 });
    gtr.addNote({ midi: 59, time: 3, duration: 0.5 }); // two notes at once: keep the top one
    return new Uint8Array(m.toArray());
  }

  it('lists the guitar track first and builds a playable song', () => {
    const c = parseMidi(makeMidi(), 'riff.mid');
    expect(c.map((x) => x.name)).toEqual(['Lead', 'Piano']);
    const song = c[0].build();
    expect(song.bpm).toBe(100);
    expect(song.notes.map((n) => n.midi)).toEqual([52, 55, 57, 55, 52, 50, 52, 64]);
    song.notes.forEach((n) => expect(STANDARD_TUNING[n.string] + n.fret).toBe(n.midi));
    expect(Math.abs(song.notes[3].time - 0.9)).toBeLessThan(0.01);
    expect(song.beats[1].time).toBeCloseTo(0.6, 2);
  });

  it('reduces a chord-only track to one note per chord', () => {
    const song = parseMidi(makeMidi(), 'riff.mid')[1].build();
    expect(song.notes).toHaveLength(1);
    expect(song.notes[0].midi).toBe(67);
  });
});

describe('Guitar Pro import', () => {
  // 120 bpm 4/4 = 2 s per bar. Bars: 1 | 2 (repeat start) | 3 (1st ending, repeat ×2) | 4 (2nd ending) | 5 at 60 bpm.
  const tex = `\\title "Repeat Test"
\\tempo 120
.
\\track "Bass"
\\staff {tabs}
\\tuning (G2 D2 A1 E1)
:1 0.4 | 0.4 | 0.4 | 0.4 | 0.4
\\track "Lead Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
:4 0.6 3.6 0.5 2.5 |
\\ro 0.4 2.4 0.3 2.3 |
\\ae 1 \\rc 2 5.2 5.2 5.2 {t} 5.2 |
\\ae 2 7.1 7.1 7.1 7.1 |
\\tempo 60 (0.6 3.5) r r r
`;

  async function gpBytes() {
    const s = new at.Settings();
    const imp = new at.importer.AlphaTexImporter();
    imp.initFromString(tex, s);
    return new at.exporter.Gp7Exporter().export(imp.readScore(), s);
  }

  it('lists the 6-string guitar first', async () => {
    const c = await parseGuitarPro(await gpBytes(), 'test.gp');
    expect(c.map((x) => x.name)).toEqual(['Lead Guitar', 'Bass']);
  });

  it('expands repeats and endings, applies tempo changes, keeps string/fret', async () => {
    const song = (await parseGuitarPro(await gpBytes(), 'test.gp'))[0].build();
    expect(song.tuning).toEqual(STANDARD_TUNING);
    // Played order: bar 1, 2, 3 (1st ending), 2, 4 (2nd ending), 5
    const bars = song.beats.filter((b) => b.downbeat).map((b) => b.time);
    expect(bars).toEqual([0, 2, 4, 6, 8, 10]);
    expect(song.duration).toBeCloseTo(14, 5); // last bar at 60 bpm = 4 s

    const at2 = (t: number) => song.notes.filter((n) => Math.abs(n.time - t) < 1e-6);
    expect(at2(0)[0]).toMatchObject({ string: 0, fret: 0, midi: 40 });
    expect(at2(0.5)[0]).toMatchObject({ string: 0, fret: 3, midi: 43 });
    expect(at2(4)[0]).toMatchObject({ string: 4, fret: 5, midi: 64 }); // 1st ending
    expect(at2(8)[0]).toMatchObject({ string: 5, fret: 7, midi: 71 }); // 2nd ending
    // Tied note (beat 4 of bar 3) extends the previous note instead of adding one.
    expect(song.notes.filter((n) => n.time >= 4 && n.time < 6)).toHaveLength(3);
    // Chord in the last bar: keep the highest note only.
    expect(at2(10)).toHaveLength(1);
    expect(at2(10)[0].midi).toBe(48);
    expect(song.notes.length).toBe(4 + 4 + 3 + 4 + 4 + 1);
  });
});
