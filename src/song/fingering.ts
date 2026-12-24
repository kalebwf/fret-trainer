import { STANDARD_TUNING } from './model';

export interface Fingering {
  string: number;
  fret: number;
}

/**
 * Pick a string and fret for each pitch, the way a guitarist would:
 * the fretting hand covers a 4-fret window (index finger at `hand`), shifting
 * that window costs effort, and open strings can be played from any position.
 * Solved as a lowest-cost path (Viterbi) over (string/fret choice, hand position).
 * Pitches the guitar can't reach are moved by octaves into range.
 */
export function assignFingering(
  midis: number[],
  tuning: number[] = STANDARD_TUNING,
  maxFret = 20,
): Fingering[] {
  if (midis.length === 0) return [];
  const low = tuning[0];
  const high = tuning[tuning.length - 1] + maxFret;
  const HANDS = maxFret; // hand positions 1..maxFret

  interface State {
    f: Fingering;
    hand: number;
  }

  const layers: State[][] = midis.map((raw) => {
    let m = raw;
    while (m < low) m += 12;
    while (m > high) m -= 12;
    const states: State[] = [];
    tuning.forEach((open, s) => {
      const fret = m - open;
      if (fret < 0 || fret > maxFret) return;
      if (fret === 0) {
        for (let h = 1; h <= HANDS; h++) states.push({ f: { string: s, fret }, hand: h });
      } else {
        for (let h = Math.max(1, fret - 3); h <= fret; h++) states.push({ f: { string: s, fret }, hand: h });
      }
    });
    return states;
  });

  const stateCost = (st: State) => {
    if (st.f.fret === 0) return 0.1;
    // Slight preference for lower frets, and for not leaning on the pinky stretch.
    return 0.03 * st.f.fret + (st.f.fret - st.hand === 3 ? 0.05 : 0);
  };
  const moveCost = (a: State, b: State) => {
    const shift = a.hand === b.hand ? 0 : 0.5 + 0.15 * Math.abs(a.hand - b.hand);
    return shift + 0.1 * Math.abs(a.f.string - b.f.string);
  };

  let cost = layers[0].map(stateCost);
  const back: Int32Array[] = [new Int32Array(layers[0].length).fill(-1)];
  for (let i = 1; i < layers.length; i++) {
    const prev = layers[i - 1];
    const cur = layers[i];
    const next = new Array<number>(cur.length);
    const ptr = new Int32Array(cur.length);
    for (let c = 0; c < cur.length; c++) {
      let best = Infinity;
      let bi = 0;
      for (let p = 0; p < prev.length; p++) {
        const v = cost[p] + moveCost(prev[p], cur[c]);
        if (v < best) {
          best = v;
          bi = p;
        }
      }
      next[c] = best + stateCost(cur[c]);
      ptr[c] = bi;
    }
    cost = next;
    back.push(ptr);
  }

  let idx = 0;
  for (let k = 1; k < cost.length; k++) if (cost[k] < cost[idx]) idx = k;
  const out: Fingering[] = new Array(midis.length);
  for (let i = midis.length - 1; i >= 0; i--) {
    out[i] = layers[i][idx].f;
    idx = back[i][idx];
  }
  return out;
}
