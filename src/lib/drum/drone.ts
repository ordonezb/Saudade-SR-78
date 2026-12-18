/** The analog drone: two detuned reed-like oscillators per voice through a low-pass filter. */

export type IntervalId = "octave" | "fifth" | "fourth" | "maj3" | "min3";

export interface DroneParams {
  on: boolean;
  /** 0 = C ... 11 = B */
  root: number;
  octave: 2 | 3;
  /** Harmony voice on/off */
  voice2: boolean;
  interval: IntervalId;
  /** 0..1 filter brightness */
  tone: number;
  /** 0..1 */
  volume: number;
}

export const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

export const INTERVALS: readonly { id: IntervalId; label: string; semitones: number }[] = [
  { id: "octave", label: "Octave", semitones: 12 },
  { id: "fifth", label: "Fifth", semitones: 7 },
  { id: "fourth", label: "Fourth", semitones: 5 },
  { id: "maj3", label: "Major 3rd", semitones: 4 },
  { id: "min3", label: "Minor 3rd", semitones: 3 },
];

export const DEFAULT_DRONE: DroneParams = {
  on: false,
  root: 2,
  octave: 2,
  voice2: true,
  interval: "fifth",
  tone: 0.45,
  volume: 0.5,
};

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** [root, harmony] in Hz. Octave 2 starts at C2 (65.4 Hz). */
export function droneFrequencies(p: DroneParams): [number, number] {
  const rootMidi = 12 * (p.octave + 1) + p.root;
  const semis = INTERVALS.find((i) => i.id === p.interval)?.semitones ?? 7;
  return [midiToHz(rootMidi), midiToHz(rootMidi + semis)];
}

/** Filter cutoff: from a dark sub-drone (about 140 Hz) to a bright, reedy tone (about 5 kHz). */
export function toneCutoff(tone: number): number {
  const t = Math.min(1, Math.max(0, tone));
  return 140 * Math.pow(5200 / 140, t);
}

function droneLevel(volume: number): number {
  return volume * volume * 0.8;
}

interface Voice {
  oscs: OscillatorNode[];
  gain: GainNode;
}

function makeVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  freq: number,
  lfoRate: number,
  t0: number,
): Voice {
  const gain = ctx.createGain();
  gain.connect(dest);
  const oscs: OscillatorNode[] = [];
  const add = (type: OscillatorType, f: number, detune: number, level: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = level;
    o.connect(g).connect(gain);
    o.start(t0);
    oscs.push(o);
    return o;
  };
  add("sawtooth", freq, -5, 0.45);
  const b = add("sawtooth", freq, 5, 0.45);
  // A very slow drift on one oscillator makes the beating breathe.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = lfoRate;
  const depth = ctx.createGain();
  depth.gain.value = 5;
  lfo.connect(depth).connect(b.detune);
  lfo.start(t0);
  oscs.push(lfo);
  return { oscs, gain };
}

export interface DroneNodes {
  /** Overall on/off envelope. */
  gate: GainNode;
  update(p: DroneParams, smooth: boolean): void;
  stop(time: number): void;
}

/** Builds the drone and connects it to `dest` (the bus that feeds tape warmth and reverb). */
export function createDrone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  p: DroneParams,
  t0: number,
): DroneNodes {
  const gate = ctx.createGain();
  gate.gain.value = 0;
  const level = ctx.createGain();
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 0.9;
  lp.connect(level).connect(gate).connect(dest);

  const [f1, f2] = droneFrequencies(p);
  const v1 = makeVoice(ctx, lp, f1, 0.11, t0);
  const v2 = makeVoice(ctx, lp, f2, 0.17, t0);

  const set = (param: AudioParam, value: number, smooth: boolean, tc = 0.04) => {
    if (smooth) param.setTargetAtTime(value, ctx.currentTime, tc);
    else param.value = value;
  };

  const nodes: DroneNodes = {
    gate,
    update(next, smooth) {
      const [a, b] = droneFrequencies(next);
      for (const o of v1.oscs.slice(0, 2)) set(o.frequency, a, smooth);
      for (const o of v2.oscs.slice(0, 2)) set(o.frequency, b, smooth);
      set(v2.gain.gain, next.voice2 ? 0.8 : 0, smooth, 0.08);
      set(lp.frequency, Math.min(toneCutoff(next.tone), ctx.sampleRate * 0.45), smooth);
      set(level.gain, droneLevel(next.volume), smooth);
    },
    stop(time) {
      for (const o of [...v1.oscs, ...v2.oscs]) o.stop(time);
    },
  };
  nodes.update(p, false);
  return nodes;
}
