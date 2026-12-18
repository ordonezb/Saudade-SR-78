export type StepValue = 0 | 1 | 2; // off / normal / accent

export type SignatureId = "4/4" | "3/4" | "6/8" | "5/4";

export interface SignatureDef {
  id: SignatureId;
  /** Number of sixteenth-note steps in one bar. */
  steps: number;
  /** Steps per visual beat group. */
  group: number;
  numerator: number;
  /** MIDI denominator as a power of two (2 = quarter, 3 = eighth). */
  denominatorPow: number;
}

export const SIGNATURE_IDS: readonly SignatureId[] = ["4/4", "3/4", "6/8", "5/4"];

export const SIGNATURES: Record<SignatureId, SignatureDef> = {
  "4/4": { id: "4/4", steps: 16, group: 4, numerator: 4, denominatorPow: 2 },
  "3/4": { id: "3/4", steps: 12, group: 4, numerator: 3, denominatorPow: 2 },
  "6/8": { id: "6/8", steps: 12, group: 6, numerator: 6, denominatorPow: 3 },
  "5/4": { id: "5/4", steps: 20, group: 4, numerator: 5, denominatorPow: 2 },
};

/** Rows always hold this many steps; only the first `steps` of the meter are used. */
export const MAX_STEPS = 20;

export interface TrackDef {
  id: string;
  name: string;
  short: string;
  /** General MIDI drum note. */
  midi: number;
  pan: number;
  defaultVolume: number;
}

export const TRACKS: readonly TrackDef[] = [
  { id: "kick", name: "Kick", short: "BD", midi: 36, pan: 0, defaultVolume: 0.85 },
  { id: "snare", name: "Snare", short: "SD", midi: 38, pan: 0, defaultVolume: 0.75 },
  { id: "rim", name: "Rim / Clave", short: "RS", midi: 37, pan: 0.15, defaultVolume: 0.7 },
  { id: "chh", name: "Closed Hat", short: "CH", midi: 42, pan: 0.2, defaultVolume: 0.55 },
  { id: "ohh", name: "Open Hat", short: "OH", midi: 46, pan: 0.2, defaultVolume: 0.5 },
  { id: "shaker", name: "Shaker", short: "MA", midi: 70, pan: -0.3, defaultVolume: 0.55 },
  { id: "conga", name: "Conga", short: "CG", midi: 63, pan: -0.2, defaultVolume: 0.7 },
  { id: "tamb", name: "Tambourine", short: "TB", midi: 54, pan: 0.3, defaultVolume: 0.55 },
];

export const TRACK_COUNT = TRACKS.length;

export interface TrackParams {
  /** 0..1 */
  volume: number;
  /** semitones, -12..12 */
  pitch: number;
  /** 0..1, 0.5 = natural length */
  decay: number;
  mute: boolean;
  solo: boolean;
}

export interface Pattern {
  id: string;
  name: string;
  factory: boolean;
  signature: SignatureId;
  bpm: number;
  /** 0..75 (%) */
  swing: number;
  /** [track][step], each row MAX_STEPS long */
  steps: StepValue[][];
  tracks: TrackParams[];
  /** Sound id per track: a built-in sound from sounds.ts or an uploaded sample. */
  sounds: string[];
}

export interface MasterParams {
  /** 0..1 */
  volume: number;
  /** 0..1 tape warmth */
  warmth: number;
  /** 0..1 reverb amount */
  reverb: number;
}

export const DEFAULT_MASTER: MasterParams = { volume: 0.8, warmth: 0.35, reverb: 0.25 };
