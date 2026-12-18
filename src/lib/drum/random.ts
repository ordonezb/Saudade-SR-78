import { emptySteps } from "./timing";
import { SIGNATURES, type SignatureId, type StepValue } from "./types";

interface Feel {
  /** Step index of every beat. */
  beats: number[];
  /** Beats that carry the snare / tambourine. */
  backbeats: number[];
  /** Extra kick placements with their likelihood. */
  kickOpt: [number, number][];
  /** Clave-like rim figures that fit the meter. */
  claves: number[][];
}

const FEELS: Record<SignatureId, Feel> = {
  "4/4": {
    beats: [0, 4, 8, 12],
    backbeats: [4, 12],
    kickOpt: [
      [8, 0.7],
      [10, 0.35],
      [6, 0.3],
      [3, 0.25],
      [11, 0.2],
      [14, 0.15],
    ],
    claves: [
      [0, 3, 6, 10, 12],
      [0, 3, 6, 10, 13],
      [0, 3, 7, 10, 12],
      [2, 4, 8, 11, 14],
    ],
  },
  "3/4": {
    beats: [0, 4, 8],
    backbeats: [4, 8],
    kickOpt: [
      [10, 0.3],
      [6, 0.25],
      [11, 0.15],
    ],
    claves: [
      [4, 8],
      [4, 6, 8],
      [2, 4, 8, 10],
      [0, 6, 8],
    ],
  },
  "6/8": {
    beats: [0, 6],
    backbeats: [6],
    kickOpt: [
      [10, 0.4],
      [4, 0.3],
      [8, 0.2],
      [3, 0.15],
    ],
    claves: [
      [0, 4, 6, 10],
      [0, 3, 6, 9],
      [2, 4, 8, 10],
      [0, 4, 8],
    ],
  },
  "5/4": {
    beats: [0, 4, 8, 12, 16],
    backbeats: [8, 16],
    kickOpt: [
      [12, 0.85],
      [6, 0.3],
      [10, 0.25],
      [14, 0.2],
      [19, 0.15],
    ],
    claves: [
      [0, 3, 6, 12, 16],
      [0, 6, 12, 14, 18],
      [2, 6, 10, 12, 16],
    ],
  },
};

const STYLES = ["latin", "electro", "folk"] as const;
const HAT_MODES = ["eighths", "sixteenths", "offbeat"] as const;

/**
 * Builds a groove that makes musical sense for the meter: a kick on the downbeat,
 * backbeats or a clave figure, a steady pulse on hats or shaker, and a few
 * syncopated percussion hits.
 */
export function generateRandom(sig: SignatureId, rng: () => number = Math.random): StepValue[][] {
  const n = SIGNATURES[sig].steps;
  const feel = FEELS[sig];
  const rows = emptySteps();

  const set = (track: number, step: number, v: StepValue) => {
    const r = rows[track];
    if (r && step >= 0 && step < n) r[step] = v;
  };
  const chance = (p: number) => rng() < p;
  const pick = <T>(arr: readonly T[], fallback: T): T =>
    arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))] ?? fallback;

  const beatSet = new Set(feel.beats);
  const pulses: number[] = [];
  for (let s = 0; s < n; s += 2) pulses.push(s);
  const offbeats = pulses.filter((s) => !beatSet.has(s));
  const style = pick(STYLES, "latin");

  // Kick: always the downbeat.
  set(0, 0, 2);
  if (style === "latin" && sig === "4/4" && chance(0.6)) {
    for (const s of [3, 4, 7, 11, 12, 15]) set(0, s, 1);
    set(0, 8, 2);
  } else {
    for (const [s, p] of feel.kickOpt) if (chance(p)) set(0, s, 1);
  }

  // Snare on the backbeats, with the odd ghost note.
  if (style !== "latin" || chance(0.2)) {
    for (const b of feel.backbeats) if (chance(0.92)) set(1, b, 2);
    for (const b of feel.beats) if (b > 0 && chance(0.12)) set(1, b - 1, 1);
  }

  // Rim / clave figure.
  if (style === "latin" || chance(0.3)) {
    const clave = pick(feel.claves, [0]);
    clave.forEach((s, i) => set(2, s, i === 0 ? 2 : 1));
  }

  // Hats.
  const hatMode = style === "folk" && chance(0.5) ? "none" : pick(HAT_MODES, "eighths");
  if (hatMode === "eighths") {
    const accentBeats = chance(0.5);
    for (const s of pulses) set(3, s, accentBeats && beatSet.has(s) ? 2 : 1);
  } else if (hatMode === "sixteenths") {
    for (let s = 0; s < n; s++) set(3, s, beatSet.has(s) ? 2 : 1);
  } else if (hatMode === "offbeat") {
    for (const s of offbeats) set(3, s, 1);
  }
  if (hatMode !== "none" && offbeats.length > 0 && chance(0.5)) {
    const s = pick(offbeats, 2);
    set(4, s, 1);
    set(3, s, 0);
  }

  // Shaker carries the pulse in latin and folk grooves.
  const shakerChance = { latin: 0.8, folk: 0.8, electro: 0.25 }[style];
  if (chance(shakerChance) || hatMode === "none") {
    if (hatMode !== "sixteenths" && chance(0.5)) {
      for (let s = 0; s < n; s++) set(5, s, offbeats.includes(s) ? 2 : 1);
    } else {
      for (const s of pulses) set(5, s, offbeats.includes(s) ? 2 : 1);
    }
  }

  // Conga: a few syncopated hits off the beat.
  const congaChance = { latin: 0.7, electro: 0.4, folk: 0.15 }[style];
  if (chance(congaChance)) {
    const candidates: number[] = [];
    for (let s = 1; s < n; s++) if (!beatSet.has(s)) candidates.push(s);
    const count = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < count && candidates.length > 0; i++) {
      const idx = Math.min(candidates.length - 1, Math.floor(rng() * candidates.length));
      const s = candidates.splice(idx, 1)[0];
      if (s !== undefined) set(6, s, i === 0 ? 2 : 1);
    }
  }

  // Tambourine.
  if (style === "folk" && chance(0.8)) {
    for (const b of feel.backbeats) set(7, b, 2);
    if (chance(0.4)) for (const s of offbeats) set(7, s, 1);
  } else if (style === "latin" && chance(0.3)) {
    for (const s of offbeats) set(7, s, 1);
  } else if (style === "electro" && chance(0.2)) {
    for (const b of feel.backbeats) set(7, b, 1);
  }

  return rows;
}
