/**
 * The synthesized drum voices, one per built-in sound in sounds.ts. Each works on a
 * BaseAudioContext, so live playback and the offline WAV render sound the same.
 */
import { noiseBuffer, saturationCurve } from "./dsp";

export interface VoiceArgs {
  ctx: BaseAudioContext;
  /** Where the hit goes; its level is already set from volume and accent. */
  out: AudioNode;
  /** Start time on the audio clock. */
  t: number;
  /** Pitch ratio from the Tune knob (1 = as designed). */
  r: number;
  /** Length multiplier from the Decay knob (1 = natural). */
  dm: number;
}

export type VoiceFn = (v: VoiceArgs) => void;

const END_LEVEL = 0.001;

function ampEnv(
  ctx: BaseAudioContext,
  t: number,
  peak: number,
  attack: number,
  decay: number,
): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(END_LEVEL * peak, t + attack + decay);
  g.gain.linearRampToValueAtTime(0, t + attack + decay + 0.01);
  return g;
}

/** Like ampEnv, but silent until `t`: for a burst that starts after its source. */
function burst(
  ctx: BaseAudioContext,
  t: number,
  peak: number,
  attack: number,
  decay: number,
): GainNode {
  const g = ctx.createGain();
  g.gain.value = 0;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(END_LEVEL * peak, t + attack + decay);
  g.gain.linearRampToValueAtTime(0, t + attack + decay + 0.01);
  return g;
}

function osc(
  ctx: BaseAudioContext,
  type: OscillatorType,
  freq: number,
  t: number,
  stop: number,
): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.start(t);
  o.stop(stop);
  return o;
}

function noise(ctx: BaseAudioContext, t: number, stop: number): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  src.start(t, (t * 0.6180339887) % 1);
  src.stop(stop);
  return src;
}

const METAL_FREQS = [205.3, 304.4, 369.6, 522.7, 540, 800];

/** Six detuned square waves: the classic analog cymbal source. */
function metal(ctx: BaseAudioContext, t: number, stop: number, ratio: number): GainNode {
  const mix = ctx.createGain();
  mix.gain.value = 1 / METAL_FREQS.length;
  for (const f of METAL_FREQS) osc(ctx, "square", f * ratio, t, stop).connect(mix);
  return mix;
}

function filter(
  ctx: BaseAudioContext,
  type: BiquadFilterType,
  freq: number,
  q = 0.7,
): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = Math.min(freq, ctx.sampleRate * 0.45);
  f.Q.value = q;
  return f;
}

// ------------------------------------------------------------------ kicks

interface KickSpec {
  freq: number;
  /** Start of the downward sweep, as a multiple of freq. */
  sweep: number;
  sweepTime: number;
  decay: number;
  peak: number;
  wave?: OscillatorType;
  click: number;
  clickTone: number;
  clickDecay: number;
  /** Tape-style saturation, with the highs rolled off above `tone` Hz. */
  drive?: { amount: number; tone: number };
}

/** A sine (or triangle) with a fast downward sweep and a soft click. */
function kick(s: KickSpec): VoiceFn {
  return ({ ctx, out, t, r, dm }) => {
    const d = s.decay * dm;
    const stop = t + d + 0.1;
    const f0 = s.freq * r;
    const o = osc(ctx, s.wave ?? "sine", f0 * s.sweep, t, stop);
    o.frequency.exponentialRampToValueAtTime(f0, t + s.sweepTime);
    const e = ampEnv(ctx, t, s.peak, 0.002, d);
    o.connect(e);
    if (s.drive) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = saturationCurve(s.drive.amount);
      e.connect(shaper)
        .connect(filter(ctx, "lowpass", s.drive.tone))
        .connect(out);
    } else {
      e.connect(out);
    }
    const click = noise(ctx, t, t + s.clickDecay + 0.04);
    click
      .connect(filter(ctx, "lowpass", s.clickTone))
      .connect(ampEnv(ctx, t, s.click, 0.001, s.clickDecay))
      .connect(out);
  };
}

// ----------------------------------------------------------------- snares

/** Two tuned shells plus a noise rattle. */
const snare808: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.17 * dm;
  const stop = t + d + 0.12;
  const o1 = osc(ctx, "triangle", 190 * r, t, stop);
  o1.frequency.exponentialRampToValueAtTime(165 * r, t + 0.06);
  o1.connect(ampEnv(ctx, t, 0.75, 0.001, 0.11 * dm)).connect(out);
  const o2 = osc(ctx, "sine", 335 * r, t, stop);
  o2.connect(ampEnv(ctx, t, 0.35, 0.001, 0.06 * dm)).connect(out);
  const n = noise(ctx, t, stop);
  n.connect(filter(ctx, "highpass", 1400))
    .connect(filter(ctx, "lowpass", 9000))
    .connect(ampEnv(ctx, t, 0.75, 0.001, d))
    .connect(out);
};

/** A soft sweep of wire brushes with a faint shell underneath. */
const snareBrush: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.2 * dm;
  const stop = t + d + 0.14;
  noise(ctx, t, stop)
    .connect(filter(ctx, "bandpass", 3200 * Math.sqrt(r), 0.5))
    .connect(filter(ctx, "highpass", 1100))
    .connect(ampEnv(ctx, t, 1.2, 0.014, d))
    .connect(out);
  osc(ctx, "triangle", 185 * r, t, stop)
    .connect(ampEnv(ctx, t, 0.25, 0.002, 0.07 * dm))
    .connect(out);
};

/** A short, high-tuned snare with a rim click. */
const snareTight: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.085 * dm;
  const stop = t + d + 0.1;
  const o = osc(ctx, "triangle", 250 * r, t, stop);
  o.frequency.exponentialRampToValueAtTime(215 * r, t + 0.03);
  o.connect(ampEnv(ctx, t, 0.7, 0.001, 0.06 * dm)).connect(out);
  osc(ctx, "square", 520 * r, t, stop)
    .connect(ampEnv(ctx, t, 0.22, 0.0005, 0.012))
    .connect(filter(ctx, "highpass", 400))
    .connect(out);
  noise(ctx, t, stop)
    .connect(filter(ctx, "highpass", 2600))
    .connect(filter(ctx, "lowpass", 10000))
    .connect(ampEnv(ctx, t, 0.8, 0.001, d))
    .connect(out);
};

/** Three quick noise bursts and a tail: many hands not quite together. */
const clap: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.16 * dm;
  const stop = t + d + 0.16;
  const body = filter(ctx, "highpass", 600);
  noise(ctx, t, stop)
    .connect(filter(ctx, "bandpass", 1200 * Math.sqrt(r), 1.3))
    .connect(body);
  for (const offset of [0, 0.012, 0.024]) {
    body.connect(burst(ctx, t + offset, 2.4, 0.001, 0.012)).connect(out);
  }
  body.connect(burst(ctx, t + 0.034, 2.6, 0.001, d)).connect(out);
};

// ------------------------------------------------------------- percussion

/** The original rim / clave: a short woody ping. */
const rimshot: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.05 * dm;
  const stop = t + d + 0.08;
  const hp = filter(ctx, "highpass", 500);
  hp.connect(out);
  osc(ctx, "sine", 2480 * r, t, stop)
    .connect(ampEnv(ctx, t, 0.8, 0.0005, d))
    .connect(hp);
  osc(ctx, "triangle", 1720 * r, t, stop)
    .connect(ampEnv(ctx, t, 0.6, 0.0005, d * 0.6))
    .connect(hp);
  osc(ctx, "square", 470 * r, t, stop)
    .connect(ampEnv(ctx, t, 0.3, 0.0005, 0.012))
    .connect(hp);
};

/** Two hardwood sticks: a pure, ringing high note. */
const claves: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.09 * dm;
  const stop = t + d + 0.08;
  const hp = filter(ctx, "highpass", 1200);
  hp.connect(out);
  osc(ctx, "sine", 2500 * r, t, stop)
    .connect(ampEnv(ctx, t, 1, 0.0005, d))
    .connect(hp);
  osc(ctx, "sine", 5020 * r, t, stop)
    .connect(ampEnv(ctx, t, 0.2, 0.0005, d * 0.35))
    .connect(hp);
};

/** Hollow and lower than the claves, with a small knock. */
const woodblock: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.07 * dm;
  const stop = t + d + 0.08;
  osc(ctx, "sine", 900 * r, t, stop)
    .connect(ampEnv(ctx, t, 0.9, 0.0005, d))
    .connect(out);
  osc(ctx, "triangle", 1380 * r, t, stop)
    .connect(ampEnv(ctx, t, 0.5, 0.0005, d * 0.5))
    .connect(out);
  noise(ctx, t, t + 0.04)
    .connect(filter(ctx, "bandpass", 2500, 1))
    .connect(ampEnv(ctx, t, 0.3, 0.0005, 0.008))
    .connect(out);
};

interface NoiseSpec {
  band: number;
  q: number;
  highpass: number;
  peak: number;
  attack: number;
  decay: number;
}

/** Shaker, cabasa and maracas: a band of noise with a soft or sharp attack. */
function noiseBurst(s: NoiseSpec): VoiceFn {
  return ({ ctx, out, t, r, dm }) => {
    const d = s.decay * dm;
    const stop = t + d + 0.1;
    noise(ctx, t, stop)
      .connect(filter(ctx, "bandpass", s.band * Math.sqrt(r), s.q))
      .connect(filter(ctx, "highpass", s.highpass))
      .connect(ampEnv(ctx, t, s.peak, s.attack, d))
      .connect(out);
  };
}

/** Bright jingles with a short second rattle. */
const tambourine: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.16 * dm;
  const stop = t + d + 0.14;
  const bp = filter(ctx, "bandpass", 9200 * Math.sqrt(r), 1.6);
  const hp = filter(ctx, "highpass", 6000);
  noise(ctx, t, stop).connect(hp);
  const m = metal(ctx, t, stop, r * 1.55);
  m.gain.value = 0.25;
  m.connect(hp);
  hp.connect(bp);
  bp.connect(ampEnv(ctx, t, 1.5, 0.002, d)).connect(out);
  bp.connect(ampEnv(ctx, t + 0.028, 0.6, 0.004, d * 0.6)).connect(out);
};

/** Two square waves a fifth-and-a-bit apart: the 808 cowbell. */
const cowbell: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.32 * dm;
  const stop = t + d + 0.1;
  const mix = ctx.createGain();
  mix.gain.value = 0.5;
  osc(ctx, "square", 540 * r, t, stop).connect(mix);
  osc(ctx, "square", 800 * r, t, stop).connect(mix);
  const bp = filter(ctx, "bandpass", 1600 * r, 1);
  mix.connect(bp);
  bp.connect(ampEnv(ctx, t, 1.3, 0.001, 0.04)).connect(out);
  bp.connect(ampEnv(ctx, t, 0.8, 0.001, d)).connect(out);
};

/** Congas and bongo: a pitched skin with a little slap. */
function skin(freq: number, decay: number, slapTone: number, slap: number): VoiceFn {
  return ({ ctx, out, t, r, dm }) => {
    const d = decay * dm;
    const stop = t + d + 0.1;
    const f = freq * r;
    const o = osc(ctx, "sine", f * 1.3, t, stop);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.025);
    o.connect(ampEnv(ctx, t, 1, 0.001, d)).connect(out);
    noise(ctx, t, t + 0.05)
      .connect(filter(ctx, "bandpass", slapTone, 1))
      .connect(ampEnv(ctx, t, slap, 0.0005, 0.01))
      .connect(out);
  };
}

/** A stick dragged over ridges: noise chopped by a rasp that speeds up. */
const guiro: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.2 * dm;
  const stop = t + d + 0.1;
  const chop = ctx.createGain();
  chop.gain.value = 0.5;
  const rasp = osc(ctx, "square", 36 * r, t, stop);
  rasp.frequency.linearRampToValueAtTime(72 * r, t + d);
  const depth = ctx.createGain();
  depth.gain.value = 0.5;
  rasp.connect(depth).connect(chop.gain);
  noise(ctx, t, stop)
    .connect(filter(ctx, "bandpass", 3400 * Math.sqrt(r), 2.5))
    .connect(chop)
    .connect(ampEnv(ctx, t, 2.4, 0.03, d))
    .connect(out);
};

// ----------------------------------------------------------------- cymbals

interface HatSpec {
  decay: number;
  peak: number;
  attack: number;
  band: number;
  highpass: number;
}

/** A filtered metallic cluster. Choking an open hat is handled by the caller. */
function hat(s: HatSpec): VoiceFn {
  return ({ ctx, out, t, r, dm }) => {
    const d = s.decay * dm;
    const stop = t + d + 0.1;
    metal(ctx, t, stop, r * 1.0)
      .connect(filter(ctx, "bandpass", s.band * Math.sqrt(r), 0.8))
      .connect(filter(ctx, "highpass", s.highpass * Math.sqrt(r)))
      .connect(ampEnv(ctx, t, s.peak, s.attack, d))
      .connect(out);
  };
}

/** A long, soft wash with the swish of a brush on top. */
const rideBrush: VoiceFn = ({ ctx, out, t, r, dm }) => {
  const d = 0.75 * dm;
  const stop = t + d + 0.1;
  metal(ctx, t, stop, r * 0.82)
    .connect(filter(ctx, "bandpass", 5200 * Math.sqrt(r), 0.5))
    .connect(filter(ctx, "highpass", 3500))
    .connect(ampEnv(ctx, t, 2.6, 0.004, d))
    .connect(out);
  noise(ctx, t, stop)
    .connect(filter(ctx, "highpass", 6500))
    .connect(ampEnv(ctx, t, 0.35, 0.02, d * 0.4))
    .connect(out);
};

// ---------------------------------------------------------------- registry

/** Keyed by the sound ids in sounds.ts. */
export const VOICES: Record<string, VoiceFn> = {
  "kick-808": kick({
    freq: 45,
    sweep: 2.6,
    sweepTime: 0.09,
    decay: 0.85,
    peak: 1.3,
    click: 0.15,
    clickTone: 1800,
    clickDecay: 0.012,
  }),
  "kick-cr78": kick({
    freq: 52,
    sweep: 3.2,
    sweepTime: 0.07,
    decay: 0.42,
    peak: 1.25,
    click: 0.3,
    clickTone: 1800,
    clickDecay: 0.012,
  }),
  "kick-folk": kick({
    freq: 70,
    sweep: 1.8,
    sweepTime: 0.035,
    decay: 0.2,
    peak: 1.15,
    click: 0.7,
    clickTone: 420,
    clickDecay: 0.05,
  }),
  "kick-lofi": kick({
    freq: 58,
    sweep: 4,
    sweepTime: 0.045,
    decay: 0.28,
    peak: 1.2,
    wave: "triangle",
    click: 0.45,
    clickTone: 1400,
    clickDecay: 0.015,
    drive: { amount: 3, tone: 1900 },
  }),

  "snare-808": snare808,
  "snare-brush": snareBrush,
  "snare-tight": snareTight,
  clap,

  claves,
  woodblock,
  rimshot,
  cabasa: noiseBurst({ band: 9500, q: 1.4, highpass: 7000, peak: 1.8, attack: 0.005, decay: 0.04 }),
  shaker: noiseBurst({
    band: 6200,
    q: 1.1,
    highpass: 3600,
    peak: 1.5,
    attack: 0.016,
    decay: 0.055,
  }),
  maracas: noiseBurst({
    band: 7800,
    q: 0.9,
    highpass: 5200,
    peak: 1.7,
    attack: 0.002,
    decay: 0.028,
  }),
  tambourine,
  cowbell,
  "conga-low": skin(165, 0.3, 1800, 0.3),
  "conga-high": skin(235, 0.22, 2200, 0.35),
  bongo: skin(410, 0.11, 3200, 0.45),
  guiro,

  "hh-closed": hat({ decay: 0.05, peak: 4.2, attack: 0.001, band: 10000, highpass: 7000 }),
  "hh-open": hat({ decay: 0.42, peak: 4.2, attack: 0.001, band: 10000, highpass: 7000 }),
  "hh-pedal": hat({ decay: 0.028, peak: 3.6, attack: 0.004, band: 7500, highpass: 5200 }),
  "ride-brush": rideBrush,
};
