import type { Song } from './song/model';

export interface Settings {
  deviceId: string;
  /** Measured audio delay (seconds), subtracted from detected note times. */
  latency: number;
  /** Input level below which sound is ignored (RMS). */
  noiseFloor: number;
  hitWindow: 'easy' | 'normal' | 'hard';
  octaveOk: boolean;
  metronome: boolean;
  guideTone: boolean;
  countIn: boolean;
  /** Sound goes to headphones, so the mic can't hear it. */
  headphones: boolean;
  demo: boolean;
  /** Pixels per second of song time on the highway. */
  zoom: number;
}

const DEFAULTS: Settings = {
  deviceId: '',
  latency: 0.06,
  noiseFloor: 0.006,
  hitWindow: 'normal',
  octaveOk: false,
  metronome: true,
  guideTone: false,
  countIn: true,
  headphones: false,
  demo: false,
  zoom: 240,
};

const KEY = 'fret-trainer.settings';

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Through a speaker the guide tone would reach the mic and score itself, so it needs headphones. */
export function guideToneOn(s: Pick<Settings, 'guideTone' | 'headphones'>): boolean {
  return s.guideTone && s.headphones;
}

export const HIT_WINDOWS: Record<Settings['hitWindow'], { good: number; perfect: number }> = {
  easy: { good: 0.16, perfect: 0.07 },
  normal: { good: 0.12, perfect: 0.05 },
  hard: { good: 0.08, perfect: 0.035 },
};

// ---- IndexedDB: imported songs and best scores ----

export interface BestScore {
  songId: string;
  score: number;
  accuracy: number;
  date: number;
}

let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open('fret-trainer', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('songs', { keyPath: 'id' });
        req.result.createObjectStore('scores', { keyPath: 'songId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = fn(d.transaction(store, mode).objectStore(store));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const listSongs = () => tx<Song[]>('songs', 'readonly', (s) => s.getAll() as IDBRequest<Song[]>);
export const putSong = (song: Song) => tx('songs', 'readwrite', (s) => s.put(song));
export const deleteSong = async (id: string) => {
  await tx('songs', 'readwrite', (s) => s.delete(id));
  await tx('scores', 'readwrite', (s) => s.delete(id));
};
export const listScores = () => tx<BestScore[]>('scores', 'readonly', (s) => s.getAll() as IDBRequest<BestScore[]>);

/** Save if it beats the stored best. Returns true for a new best. */
export async function recordScore(b: BestScore): Promise<boolean> {
  const prev = await tx<BestScore | undefined>('scores', 'readonly', (s) => s.get(b.songId) as IDBRequest<BestScore | undefined>);
  if (prev && prev.score >= b.score) return false;
  await tx('scores', 'readwrite', (s) => s.put(b));
  return true;
}
