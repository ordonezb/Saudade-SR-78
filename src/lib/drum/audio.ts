/**
 * Sound synthesis and the master signal chain. Everything here works on a
 * BaseAudioContext so the live machine and the offline WAV render share one path.
 */
import { audibleTracks } from "./timing";
import {
  TRACKS,
  TRACK_CHH,
  TRACK_COUNT,
  TRACK_OHH,
  type MasterParams,
  type Pattern,
  type TrackParams,
} from "./types";

export const NORMAL_LEVEL = 0.55;
export const ACCENT_LEVEL = 1;

export interface Chain {
  ctx: BaseAudioContext;
  /** One input per track. */
  trackIn: AudioNode[];
  /** Input for the drone; shares the tape warmth and reverb with the drums. */
  droneIn: AudioNode;
  /** Choke gain of the open hat that is still ringing, if any. */
  lastOpenHat: GainNode | null;
  applyMaster(m: MasterParams, smooth: boolean): void;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;
  const len = Math.floor(ctx.sampleRate * 1.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  const rng = mulberry32(808);
  for (let i = 0; i < len; i++) data[i] = rng() * 2 - 1;
  noiseCache.set(ctx, buf);
  return buf;
}

/** A dark, slightly fluttering impulse: somewhere between a spring tank and a small room. */
function makeImpulse(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 1.7);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    const rng = mulberry32(ch === 0 ? 1978 : 1980);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      lp += (rng() * 2 - 1 - lp) * 0.35;
      const flutter = 1 + 0.5 * Math.sin(2 * Math.PI * 27 * t + ch) * Math.exp(-t * 5);
      const fadeIn = t < 0.004 ? t / 0.004 : 1;
      data[i] = lp * Math.exp(-t * 3.4) * flutter * fadeIn;
    }
  }
  return buf;
}

function saturationCurve(drive: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / norm;
  }
  return curve;
}

export function buildChain(
  ctx: BaseAudioContext,
  destination: AudioNode,
  master: MasterParams,
): Chain {
  const bus = ctx.createGain();
  bus.gain.value = 0.5;

  const trackIn: AudioNode[] = TRACKS.map((t) => {
    if (typeof ctx.createStereoPanner === "function") {
      const p = ctx.createStereoPanner();
      p.pan.value = t.pan;
      p.connect(bus);
      return p;
    }
    const g = ctx.createGain();
    g.connect(bus);
    return g;
  });

  const droneIn = ctx.createGain();
  droneIn.connect(bus);

  // Reverb send
  const revSend = ctx.createGain();
  const convolver = ctx.createConvolver();
  convolver.buffer = makeImpulse(ctx);
  const revHp = ctx.createBiquadFilter();
  revHp.type = "highpass";
  revHp.frequency.value = 260;
  const revLp = ctx.createBiquadFilter();
  revLp.type = "lowpass";
  revLp.frequency.value = 4800;
  const revReturn = ctx.createGain();
  revReturn.gain.value = 1.6;

  // Tape warmth: soft saturation, a little low-end bloom and rolled-off highs
  const shaper = ctx.createWaveShaper();
  const shelf = ctx.createBiquadFilter();
  shelf.type = "lowshelf";
  shelf.frequency.value = 130;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.Q.value = 0.5;
  const makeup = ctx.createGain();
  const volume = ctx.createGain();

  bus.connect(shaper);
  bus.connect(revSend);
  revSend.connect(convolver);
  convolver.connect(revHp);
  revHp.connect(revLp);
  revLp.connect(revReturn);
  revReturn.connect(shaper);
  shaper.connect(shelf);
  shelf.connect(tone);
  tone.connect(makeup);
  makeup.connect(volume);
  volume.connect(destination);

  let lastWarmth = -1;

  const setParam = (param: AudioParam, value: number, smooth: boolean) => {
    if (smooth) param.setTargetAtTime(value, ctx.currentTime, 0.02);
    else param.value = value;
  };

  const chain: Chain = {
    ctx,
    trackIn,
    droneIn,
    lastOpenHat: null,
    applyMaster(m, smooth) {
      const drive = 0.05 + m.warmth * 2.6;
      if (m.warmth !== lastWarmth) {
        shaper.curve = saturationCurve(drive);
        lastWarmth = m.warmth;
      }
      const smallSignalGain = drive / Math.tanh(drive);
      setParam(makeup.gain, 1 / (1 + 0.55 * (smallSignalGain - 1)), smooth);
      setParam(shelf.gain, m.warmth * 4, smooth);
      setParam(tone.frequency, 19000 - m.warmth * 12500, smooth);
      setParam(revSend.gain, Math.pow(m.reverb, 1.3) * 0.8, smooth);
      setParam(volume.gain, m.volume * m.volume * 1.4, smooth);
    },
  };
  chain.applyMaster(master, false);
  return chain;
}

// ---------------------------------------------------------------- voices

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

/**
 * Plays one hit. Returns the choke gain for an open hat (so a closed hat can cut it), else null.
 */
export function triggerVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  track: number,
  t: number,
  level: number,
  p: TrackParams,
): GainNode | null {
  if (p.volume <= 0.001) return null;
  const r = Math.pow(2, p.pitch / 12);
  const dm = Math.pow(3, 2 * p.decay - 1);
  const out = ctx.createGain();
  out.gain.value = level * p.volume * p.volume * 1.3;
  out.connect(dest);

  switch (track) {
    case 0: {
      // Kick: sine with a fast downward sweep and a soft click
      const d = 0.42 * dm;
      const stop = t + d + 0.1;
      const f0 = 52 * r;
      const o = osc(ctx, "sine", f0 * 3.2, t, stop);
      o.frequency.exponentialRampToValueAtTime(f0, t + 0.07);
      const e = ampEnv(ctx, t, 1.25, 0.002, d);
      o.connect(e).connect(out);
      const click = noise(ctx, t, t + 0.05);
      const ce = ampEnv(ctx, t, 0.3, 0.001, 0.012);
      click
        .connect(filter(ctx, "lowpass", 1800))
        .connect(ce)
        .connect(out);
      return null;
    }
    case 1: {
      // Snare: two tuned shells plus a noise rattle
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
      return null;
    }
    case 2: {
      // Rim / clave: a short woody ping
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
      return null;
    }
    case 3:
    case 4: {
      // Hats: filtered metallic cluster; the open hat rings on and can be choked
      const open = track === 4;
      const d = (open ? 0.42 : 0.05) * dm;
      const stop = t + d + 0.1;
      const e = ampEnv(ctx, t, 4.2, 0.001, d);
      metal(ctx, t, stop, r * 1.0)
        .connect(filter(ctx, "bandpass", 10000 * Math.sqrt(r), 0.8))
        .connect(filter(ctx, "highpass", 7000 * Math.sqrt(r)))
        .connect(e);
      if (!open) {
        e.connect(out);
        return null;
      }
      const choke = ctx.createGain();
      e.connect(choke).connect(out);
      return choke;
    }
    case 5: {
      // Shaker / maracas: soft-attack noise burst
      const d = 0.055 * dm;
      const stop = t + d + 0.1;
      noise(ctx, t, stop)
        .connect(filter(ctx, "bandpass", 6200 * Math.sqrt(r), 1.1))
        .connect(filter(ctx, "highpass", 3600))
        .connect(ampEnv(ctx, t, 1.5, 0.016, d))
        .connect(out);
      return null;
    }
    case 6: {
      // Conga: pitched sine with a little slap
      const d = 0.22 * dm;
      const stop = t + d + 0.1;
      const f = 235 * r;
      const o = osc(ctx, "sine", f * 1.3, t, stop);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.025);
      o.connect(ampEnv(ctx, t, 1, 0.001, d)).connect(out);
      noise(ctx, t, t + 0.05)
        .connect(filter(ctx, "bandpass", 2200, 1))
        .connect(ampEnv(ctx, t, 0.35, 0.0005, 0.01))
        .connect(out);
      return null;
    }
    case 7: {
      // Tambourine: bright jingles with a short second rattle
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
      return null;
    }
    default:
      return null;
  }
}

/** Plays one hit of a track through the chain, handling hi-hat choking. */
export function triggerOnChain(
  chain: Chain,
  track: number,
  time: number,
  level: number,
  p: TrackParams,
): void {
  const dest = chain.trackIn[track];
  if (!dest) return;
  if ((track === TRACK_CHH || track === TRACK_OHH) && chain.lastOpenHat) {
    const g = chain.lastOpenHat.gain;
    g.setValueAtTime(1, time);
    g.linearRampToValueAtTime(0, time + 0.012);
    chain.lastOpenHat = null;
  }
  const choke = triggerVoice(chain.ctx, dest, track, time, level, p);
  if (track === TRACK_OHH) chain.lastOpenHat = choke;
}

/** Schedules every sounding track of one step at `time`. */
export function scheduleStep(chain: Chain, pattern: Pattern, step: number, time: number): void {
  const audible = audibleTracks(pattern.tracks);
  for (let t = 0; t < TRACK_COUNT; t++) {
    const v = pattern.steps[t]?.[step] ?? 0;
    const p = pattern.tracks[t];
    if (v === 0 || !p || !audible[t]) continue;
    triggerOnChain(chain, t, time, v === 2 ? ACCENT_LEVEL : NORMAL_LEVEL, p);
  }
}
