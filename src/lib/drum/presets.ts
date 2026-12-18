import { KITS, defaultSounds } from "./sounds";
import { defaultTracks, emptyRow } from "./timing";
import { TRACKS, type Pattern, type SignatureId, type StepValue } from "./types";

/** "X" accent, "x" normal, anything else off. */
function row(s: string): StepValue[] {
  const out = emptyRow();
  for (let i = 0; i < s.length && i < out.length; i++) {
    const c = s[i];
    out[i] = c === "X" ? 2 : c === "x" ? 1 : 0;
  }
  return out;
}

interface PresetSpec {
  id: string;
  name: string;
  signature: SignatureId;
  bpm: number;
  swing: number;
  /** Kit id; the original Bossa CR-78 sounds when left out. */
  kit?: string;
  /** keyed by track id */
  rows: Record<string, string>;
  tune?: Record<string, { pitch?: number; decay?: number; volume?: number }>;
}

function build(spec: PresetSpec): Pattern {
  const tracks = defaultTracks();
  TRACKS.forEach((t, i) => {
    const tweak = spec.tune?.[t.id];
    const params = tracks[i];
    if (!tweak || !params) return;
    if (tweak.pitch !== undefined) params.pitch = tweak.pitch;
    if (tweak.decay !== undefined) params.decay = tweak.decay;
    if (tweak.volume !== undefined) params.volume = tweak.volume;
  });
  return {
    id: spec.id,
    name: spec.name,
    factory: true,
    signature: spec.signature,
    bpm: spec.bpm,
    swing: spec.swing,
    steps: TRACKS.map((t) => row(spec.rows[t.id] ?? "")),
    tracks,
    sounds: [...(KITS.find((k) => k.id === spec.kit)?.sounds ?? defaultSounds())],
  };
}

const BOSSA_CLASSIC: PresetSpec = {
  id: "bossa-nova-classic",
  name: "Bossa Nova Classic",
  signature: "4/4",
  bpm: 72,
  swing: 0,
  rows: {
    kick: "X..xx..xX..xx..x",
    rim: "X..x..x...x..x..",
    chh: "xxxxxxxxxxxxxxxx",
    shaker: "..x...x...x...x.",
  },
  tune: { kick: { decay: 0.4, volume: 0.75 }, chh: { volume: 0.45 }, shaker: { volume: 0.4 } },
};

const PRESET_SPECS: PresetSpec[] = [
  BOSSA_CLASSIC,
  {
    id: "folk-waltz",
    name: "Folk Waltz (3/4)",
    signature: "3/4",
    bpm: 96,
    swing: 10,
    kit: "acoustic-folk",
    rows: {
      kick: "X...........",
      rim: "....x...x...",
      shaker: "x.x.x.x.x.x.",
      tamb: "....x...X...",
    },
    tune: { kick: { decay: 0.55 }, rim: { pitch: -3 } },
  },
  {
    id: "808-chill",
    name: "808 Chill",
    signature: "4/4",
    bpm: 84,
    swing: 20,
    kit: "classic-808",
    rows: {
      kick: "X.....x...x.....",
      snare: "....X.......X...",
      rim: ".......x........",
      chh: "x.x.x...x.x.x.xx",
      ohh: "......x.........",
      conga: "...........x..x.",
    },
    tune: { kick: { decay: 0.7, pitch: -2 }, snare: { decay: 0.55 } },
  },
  {
    id: "bossa-shuffle",
    name: "Bossa Shuffle",
    signature: "4/4",
    bpm: 76,
    swing: 45,
    rows: {
      kick: "X..x....X..x...x",
      rim: "x..x..x...x.x...",
      chh: "x.x.x.x.x.x.x.x.",
      shaker: "xxXxxxXxxxXxxxXx",
      conga: "......x.......xx",
    },
    tune: { kick: { decay: 0.4, volume: 0.75 }, shaker: { volume: 0.4 }, conga: { pitch: 3 } },
  },
  {
    id: "indie-folk",
    name: "Indie Folk",
    signature: "4/4",
    bpm: 104,
    swing: 8,
    kit: "acoustic-folk",
    rows: {
      kick: "X.....x.X.......",
      snare: "....X.......X...",
      shaker: "x.x.x.x.x.x.x.x.",
      tamb: "....X.......X...",
    },
    tune: { kick: { decay: 0.6 }, snare: { pitch: -2, decay: 0.6 } },
  },
];

export const FACTORY_PRESETS: readonly Pattern[] = PRESET_SPECS.map(build);

/** The pattern loaded when the machine is switched on. */
export const DEFAULT_PATTERN: Pattern = build(BOSSA_CLASSIC);
