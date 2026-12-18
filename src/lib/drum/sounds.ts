/** The catalogue of built-in sounds and kits. Pure data: the synthesis lives in voices.ts. */

export type SoundCategory = "kick" | "snare" | "perc" | "hat";

export interface SoundDef {
  id: string;
  name: string;
  category: SoundCategory;
  /** General MIDI drum note used in the MIDI export. */
  midi: number;
  /** Hi-hats cut a ringing open hat; an open hat is the one that rings. */
  hat?: "closed" | "open";
}

export const SOUND_GROUPS: readonly { category: SoundCategory; label: string }[] = [
  { category: "kick", label: "Kicks" },
  { category: "snare", label: "Snares" },
  { category: "perc", label: "Percussion" },
  { category: "hat", label: "Hats & Cymbals" },
];

export const SOUNDS: readonly SoundDef[] = [
  { id: "kick-808", name: "808 Deep", category: "kick", midi: 36 },
  { id: "kick-cr78", name: "CR-78 Soft", category: "kick", midi: 36 },
  { id: "kick-folk", name: "Folk Thump", category: "kick", midi: 36 },
  { id: "kick-lofi", name: "Lo-Fi Punch", category: "kick", midi: 36 },

  { id: "snare-808", name: "808 Crisp", category: "snare", midi: 38 },
  { id: "snare-brush", name: "Brush Snare", category: "snare", midi: 38 },
  { id: "snare-tight", name: "Tight Rim Snare", category: "snare", midi: 40 },
  { id: "clap", name: "Vintage Clap", category: "snare", midi: 39 },

  { id: "claves", name: "Claves", category: "perc", midi: 75 },
  { id: "woodblock", name: "Woodblock", category: "perc", midi: 76 },
  { id: "rimshot", name: "Rimshot", category: "perc", midi: 37 },
  { id: "cabasa", name: "Cabasa", category: "perc", midi: 69 },
  { id: "shaker", name: "Shaker", category: "perc", midi: 70 },
  { id: "maracas", name: "Maracas", category: "perc", midi: 70 },
  { id: "tambourine", name: "Tambourine", category: "perc", midi: 54 },
  { id: "cowbell", name: "Cowbell", category: "perc", midi: 56 },
  { id: "conga-low", name: "Low Conga", category: "perc", midi: 64 },
  { id: "conga-high", name: "High Conga", category: "perc", midi: 63 },
  { id: "bongo", name: "Bongo", category: "perc", midi: 60 },
  { id: "guiro", name: "Guiro", category: "perc", midi: 73 },

  { id: "hh-closed", name: "Closed HH", category: "hat", midi: 42, hat: "closed" },
  { id: "hh-open", name: "Open HH", category: "hat", midi: 46, hat: "open" },
  { id: "hh-pedal", name: "Pedal HH", category: "hat", midi: 44, hat: "closed" },
  { id: "ride-brush", name: "Brush Ride", category: "hat", midi: 51 },
];

const BY_ID = new Map(SOUNDS.map((s) => [s.id, s]));

export function findSound(id: string): SoundDef | undefined {
  return BY_ID.get(id);
}

/** The sounds the eight tracks start with (the original machine). */
export const DEFAULT_SOUNDS: readonly string[] = [
  "kick-cr78",
  "snare-808",
  "rimshot",
  "hh-closed",
  "hh-open",
  "shaker",
  "conga-high",
  "tambourine",
];

export function defaultSounds(): string[] {
  return [...DEFAULT_SOUNDS];
}

export interface Kit {
  id: string;
  name: string;
  /** One sound per track. */
  sounds: readonly string[];
}

export const KITS: readonly Kit[] = [
  { id: "bossa-cr78", name: "Bossa CR-78", sounds: DEFAULT_SOUNDS },
  {
    id: "classic-808",
    name: "Classic 808",
    sounds: [
      "kick-808",
      "snare-808",
      "clap",
      "hh-closed",
      "hh-open",
      "maracas",
      "conga-high",
      "cowbell",
    ],
  },
  {
    id: "acoustic-folk",
    name: "Acoustic Folk",
    sounds: [
      "kick-folk",
      "snare-brush",
      "woodblock",
      "hh-pedal",
      "ride-brush",
      "shaker",
      "bongo",
      "tambourine",
    ],
  },
  {
    id: "lofi-tape",
    name: "Lo-Fi Tape",
    sounds: [
      "kick-lofi",
      "snare-tight",
      "rimshot",
      "hh-pedal",
      "hh-open",
      "cabasa",
      "conga-low",
      "clap",
    ],
  },
];

/** The kit whose sounds are loaded on every track, or null for a mix of your own. */
export function kitIdOf(sounds: readonly string[]): string | null {
  return KITS.find((k) => k.sounds.every((s, i) => sounds[i] === s))?.id ?? null;
}

// ------------------------------------------------------- uploaded samples

const SAMPLE_PREFIX = "sample:";

export function sampleSoundId(sampleId: string): string {
  return SAMPLE_PREFIX + sampleId;
}

/** The sample id if this sound is an uploaded sample, else null. */
export function sampleIdOf(soundId: string): string | null {
  return soundId.startsWith(SAMPLE_PREFIX) ? soundId.slice(SAMPLE_PREFIX.length) : null;
}

/** A sound id that can be stored on a track: a built-in sound or any uploaded sample. */
export function isValidSoundId(v: unknown): v is string {
  return typeof v === "string" && (BY_ID.has(v) || sampleIdOf(v) !== null);
}

/** MIDI note for a track: the built-in sound's own note, or the track's note for a sample. */
export function soundMidi(soundId: string | undefined, trackMidi: number): number {
  return (soundId ? BY_ID.get(soundId)?.midi : undefined) ?? trackMidi;
}
