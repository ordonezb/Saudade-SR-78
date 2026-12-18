/**
 * The analog drone. WARM: two detuned reed-like oscillators per voice through a low-pass filter.
 * CELLO: a darker bowed string with body resonances, a little grit and bow noise.
 */
import { noiseBuffer, saturationCurve } from "./dsp";

export type IntervalId = "octave" | "fifth" | "fourth" | "maj3" | "min3" | "maj7" | "min7";

export type DroneMode = "warm" | "cello";

export interface DroneParams {
  on: boolean;
  mode: DroneMode;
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
  { id: "maj7", label: "Major 7th (Maj7)", semitones: 11 },
  { id: "min7", label: "Minor 7th (7)", semitones: 10 },
];

export const DEFAULT_DRONE: DroneParams = {
  on: false,
  mode: "warm",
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
  /** The oscillators that carry the note. */
  pitched: OscillatorNode[];
  /** Everything that has to be stopped, LFOs included. */
  all: AudioScheduledSourceNode[];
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
  const pitched: OscillatorNode[] = [];
  const add = (type: OscillatorType, f: number, detune: number, level: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = level;
    o.connect(g).connect(gain);
    o.start(t0);
    pitched.push(o);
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
  return { pitched, all: [...pitched, lfo], gain };
}

/** A bowed string: three slightly detuned saws sharing a slow vibrato that never quite settles. */
function makeCelloVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  freq: number,
  vibratoRate: number,
  t0: number,
): Voice {
  const gain = ctx.createGain();
  gain.connect(dest);
  const pitched: OscillatorNode[] = [];
  const all: AudioScheduledSourceNode[] = [];
  const lfo = (rate: number, amount: number): GainNode => {
    const o = ctx.createOscillator();
    o.frequency.value = rate;
    const depth = ctx.createGain();
    depth.gain.value = amount;
    o.connect(depth);
    o.start(t0);
    all.push(o);
    return depth;
  };
  // Vibrato of about 6 cents whose depth itself swells and fades.
  const vibrato = lfo(vibratoRate, 6);
  lfo(0.07, 3).connect(vibrato.gain);
  const drift = lfo(0.13, 4);
  const levels: [number, number][] = [
    [-8, 0.4],
    [7, 0.4],
    [0, 0.25],
  ];
  for (const [detune, level] of levels) {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = freq;
    o.detune.value = detune;
    vibrato.connect(o.detune);
    if (detune > 0) drift.connect(o.detune);
    const g = ctx.createGain();
    g.gain.value = level;
    o.connect(g).connect(gain);
    o.start(t0);
    pitched.push(o);
    all.push(o);
  }
  return { pitched, all, gain };
}

/** Level trims that keep the cello about as loud as the warm drone. */
const CELLO_DRIVE = 0.3;
const CELLO_MAKEUP = 1.7;

function peak(ctx: BaseAudioContext, freq: number, q: number, gainDb: number): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = "peaking";
  f.frequency.value = freq;
  f.Q.value = q;
  f.gain.value = gainDb;
  return f;
}

export interface DroneNodes {
  mode: DroneMode;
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
  const extra: AudioScheduledSourceNode[] = [];
  let v1: Voice;
  let v2: Voice;
  if (p.mode === "cello") {
    // strings -> body resonances -> gentle grit -> the Tone filter
    const body = ctx.createGain();
    body.gain.value = CELLO_DRIVE;
    const grit = ctx.createWaveShaper();
    grit.curve = saturationCurve(1.8);
    grit.oversample = "2x";
    const makeup = ctx.createGain();
    makeup.gain.value = CELLO_MAKEUP;
    body
      .connect(peak(ctx, 230, 2.2, 6))
      .connect(peak(ctx, 520, 3, 7))
      .connect(peak(ctx, 1450, 2.5, 5))
      .connect(grit)
      .connect(makeup)
      .connect(lp);
    v1 = makeCelloVoice(ctx, body, f1, 4.6, t0);
    v2 = makeCelloVoice(ctx, body, f2, 5.1, t0);

    // Bow friction: a thin band of noise whose pressure wanders.
    const bow = ctx.createBufferSource();
    bow.buffer = noiseBuffer(ctx);
    bow.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 2400;
    band.Q.value = 0.8;
    const bowLevel = ctx.createGain();
    bowLevel.gain.value = 0.035;
    const pressure = ctx.createOscillator();
    pressure.frequency.value = 0.23;
    const pressureDepth = ctx.createGain();
    pressureDepth.gain.value = 0.012;
    pressure.connect(pressureDepth).connect(bowLevel.gain);
    bow.connect(band).connect(bowLevel).connect(lp);
    bow.start(t0);
    pressure.start(t0);
    extra.push(bow, pressure);
  } else {
    v1 = makeVoice(ctx, lp, f1, 0.11, t0);
    v2 = makeVoice(ctx, lp, f2, 0.17, t0);
  }

  const set = (param: AudioParam, value: number, smooth: boolean, tc = 0.04) => {
    if (smooth) param.setTargetAtTime(value, ctx.currentTime, tc);
    else param.value = value;
  };

  const nodes: DroneNodes = {
    mode: p.mode,
    gate,
    update(next, smooth) {
      const [a, b] = droneFrequencies(next);
      for (const o of v1.pitched) set(o.frequency, a, smooth);
      for (const o of v2.pitched) set(o.frequency, b, smooth);
      set(v2.gain.gain, next.voice2 ? 0.8 : 0, smooth, 0.08);
      set(lp.frequency, Math.min(toneCutoff(next.tone), ctx.sampleRate * 0.45), smooth);
      set(level.gain, droneLevel(next.volume), smooth);
    },
    stop(time) {
      for (const o of [...v1.all, ...v2.all, ...extra]) o.stop(time);
    },
  };
  nodes.update(p, false);
  return nodes;
}
