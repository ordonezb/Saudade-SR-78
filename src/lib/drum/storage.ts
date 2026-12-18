import { DEFAULT_DRONE, INTERVALS, type DroneParams } from "./drone";
import { DEFAULT_SOUNDS, isValidSoundId } from "./sounds";
import { clamp, clampBpm, clampSwing, emptyRow } from "./timing";
import {
  DEFAULT_MASTER,
  SIGNATURES,
  TRACKS,
  type MasterParams,
  type Pattern,
  type SignatureId,
  type StepValue,
  type TrackParams,
} from "./types";

const PATTERNS_KEY = "sr78.patterns.v1";
const MASTER_KEY = "sr78.master.v1";
const DRONE_KEY = "sr78.drone.v1";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** Turns anything read from storage into a valid pattern, or null if it is unusable. */
export function sanitizePattern(raw: unknown): Pattern | null {
  if (!isRecord(raw)) return null;
  const id = raw["id"];
  const name = raw["name"];
  const signature = raw["signature"];
  if (typeof id !== "string" || typeof name !== "string") return null;
  if (typeof signature !== "string" || !(signature in SIGNATURES)) return null;
  const rawSteps = Array.isArray(raw["steps"]) ? (raw["steps"] as unknown[]) : [];
  const rawTracks = Array.isArray(raw["tracks"]) ? (raw["tracks"] as unknown[]) : [];

  const steps: StepValue[][] = TRACKS.map((_, t) => {
    const out = emptyRow();
    const src = rawSteps[t];
    if (Array.isArray(src)) {
      for (let i = 0; i < out.length; i++) {
        const v: unknown = src[i];
        out[i] = v === 2 ? 2 : v === 1 ? 1 : 0;
      }
    }
    return out;
  });

  const tracks: TrackParams[] = TRACKS.map((def, t) => {
    const src = rawTracks[t];
    const r = isRecord(src) ? src : {};
    return {
      volume: clamp(num(r["volume"], def.defaultVolume), 0, 1),
      pitch: clamp(Math.round(num(r["pitch"], 0)), -12, 12),
      decay: clamp(num(r["decay"], 0.5), 0, 1),
      mute: r["mute"] === true,
      solo: r["solo"] === true,
    };
  });

  const rawSounds = Array.isArray(raw["sounds"]) ? (raw["sounds"] as unknown[]) : [];
  const sounds = TRACKS.map((_, t) => {
    const v = rawSounds[t];
    return isValidSoundId(v) ? v : (DEFAULT_SOUNDS[t] ?? "kick-cr78");
  });

  return {
    id,
    name: name.slice(0, 40) || "Untitled",
    factory: false,
    signature: signature as SignatureId,
    bpm: clampBpm(num(raw["bpm"], 100)),
    swing: clampSwing(num(raw["swing"], 0)),
    steps,
    tracks,
    sounds,
  };
}

export function loadUserPatterns(): Pattern[] {
  try {
    const text = window.localStorage.getItem(PATTERNS_KEY);
    if (!text) return [];
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizePattern).filter((p): p is Pattern => p !== null);
  } catch {
    return [];
  }
}

export function saveUserPatterns(patterns: readonly Pattern[]): boolean {
  try {
    window.localStorage.setItem(PATTERNS_KEY, JSON.stringify(patterns));
    return true;
  } catch {
    return false;
  }
}

export function loadMaster(): MasterParams | null {
  try {
    const text = window.localStorage.getItem(MASTER_KEY);
    if (!text) return null;
    const r: unknown = JSON.parse(text);
    if (!isRecord(r)) return null;
    return {
      volume: clamp(num(r["volume"], DEFAULT_MASTER.volume), 0, 1),
      warmth: clamp(num(r["warmth"], DEFAULT_MASTER.warmth), 0, 1),
      reverb: clamp(num(r["reverb"], DEFAULT_MASTER.reverb), 0, 1),
    };
  } catch {
    return null;
  }
}

export function saveMaster(m: MasterParams): void {
  try {
    window.localStorage.setItem(MASTER_KEY, JSON.stringify(m));
  } catch {
    // storage unavailable: the setting simply isn't remembered
  }
}

/** Drone settings are remembered; the switch itself always starts off. */
export function sanitizeDrone(raw: unknown): DroneParams {
  const r = isRecord(raw) ? raw : {};
  const interval = INTERVALS.find((i) => i.id === r["interval"])?.id ?? DEFAULT_DRONE.interval;
  return {
    on: false,
    mode: r["mode"] === "cello" ? "cello" : "warm",
    root: clamp(Math.round(num(r["root"], DEFAULT_DRONE.root)), 0, 11),
    octave: r["octave"] === 3 ? 3 : 2,
    voice2: typeof r["voice2"] === "boolean" ? r["voice2"] : DEFAULT_DRONE.voice2,
    interval,
    tone: clamp(num(r["tone"], DEFAULT_DRONE.tone), 0, 1),
    volume: clamp(num(r["volume"], DEFAULT_DRONE.volume), 0, 1),
  };
}

export function loadDrone(): DroneParams | null {
  try {
    const text = window.localStorage.getItem(DRONE_KEY);
    return text ? sanitizeDrone(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

export function saveDrone(d: DroneParams): void {
  try {
    window.localStorage.setItem(DRONE_KEY, JSON.stringify(d));
  } catch {
    // storage unavailable: the setting simply isn't remembered
  }
}

export function newPatternId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `p-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}
