/**
 * The sample pool: one-shot audio files the user uploads. The original file bytes are
 * kept in IndexedDB (they are too big for localStorage) and decoded into AudioBuffers
 * that both live playback and the offline WAV render read through getSampleBuffer.
 */

export interface SampleInfo {
  id: string;
  name: string;
  /** seconds */
  duration: number;
}

interface StoredSample {
  id: string;
  name: string;
  type: string;
  bytes: ArrayBuffer;
  addedAt: number;
}

export const SAMPLE_MAX_BYTES = 15 * 1024 * 1024;
export const SAMPLE_NAME_MAX = 32;
const ACCEPTED_EXT = /\.(wav|mp3|ogg)$/i;
const ACCEPTED_TYPES = [
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
];
export const SAMPLE_ACCEPT = ".wav,.mp3,.ogg,audio/wav,audio/mpeg,audio/ogg";

/** Only .wav, .mp3 and .ogg files are taken. */
export function isAcceptedSample(file: { name: string; type: string }): boolean {
  return ACCEPTED_EXT.test(file.name) || ACCEPTED_TYPES.includes(file.type);
}

/** "My Snare 01.wav" -> "My Snare 01" */
export function sampleNameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  return (base || "Sample").slice(0, SAMPLE_NAME_MAX);
}

/**
 * How long a sample sounds, in seconds. Pitching up plays it faster and so shorter.
 * From the middle of the Decay knob upward the whole sample plays; below it the
 * sample is faded out early, down to a short blip.
 */
export function sampleLength(duration: number, rate: number, decay: number): number {
  const natural = duration / rate;
  if (decay >= 0.5) return natural;
  const d = Math.max(0, decay) * 2;
  return Math.min(natural, Math.max(0.02, natural * d * d));
}

// ---------------------------------------------------------------- buffers

const buffers = new Map<string, AudioBuffer>();

export function getSampleBuffer(id: string): AudioBuffer | undefined {
  return buffers.get(id);
}

async function decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  // An offline context decodes without needing a user gesture. decodeAudioData
  // takes ownership of the bytes, so it gets a copy.
  const ctx = new OfflineAudioContext(1, 1, 44100);
  return ctx.decodeAudioData(bytes.slice(0));
}

// -------------------------------------------------------------- IndexedDB

const DB_NAME = "sr78-samples";
const STORE = "samples";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open sample storage"));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error("Sample storage failed"));
      tx.onabort = () => reject(tx.error ?? new Error("Sample storage failed"));
    });
  } finally {
    db.close();
  }
}

/** Reads every stored sample and decodes it. Files that no longer decode are skipped. */
export async function loadSamplePool(): Promise<SampleInfo[]> {
  const stored = await withStore<StoredSample[]>("readonly", (s) => s.getAll());
  stored.sort((a, b) => a.addedAt - b.addedAt);
  const out: SampleInfo[] = [];
  for (const rec of stored) {
    try {
      const buffer = buffers.get(rec.id) ?? (await decode(rec.bytes));
      buffers.set(rec.id, buffer);
      out.push({ id: rec.id, name: rec.name, duration: buffer.duration });
    } catch {
      // unreadable file: leave it out
    }
  }
  return out;
}

/** Decodes a file and adds it to the pool. Throws if it is not playable audio. */
export async function addSample(file: File, id: string): Promise<SampleInfo> {
  if (!isAcceptedSample(file)) throw new Error("Only WAV, MP3 and OGG files can be added.");
  if (file.size > SAMPLE_MAX_BYTES) throw new Error("That file is over 15 MB.");
  const bytes = await file.arrayBuffer();
  let buffer: AudioBuffer;
  try {
    buffer = await decode(bytes);
  } catch {
    throw new Error("This browser could not read that audio file.");
  }
  const name = sampleNameFromFile(file.name);
  await withStore("readwrite", (s) =>
    s.put({ id, name, type: file.type, bytes, addedAt: Date.now() } satisfies StoredSample),
  );
  buffers.set(id, buffer);
  return { id, name, duration: buffer.duration };
}

export async function renameSample(id: string, name: string): Promise<void> {
  const rec = await withStore<StoredSample | undefined>("readonly", (s) => s.get(id));
  if (!rec) return;
  await withStore("readwrite", (s) => s.put({ ...rec, name }));
}

export async function deleteSample(id: string): Promise<void> {
  await withStore("readwrite", (s) => s.delete(id));
  buffers.delete(id);
}
