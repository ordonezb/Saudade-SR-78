/**
 * Sound synthesis and the master signal chain. Everything here works on a
 * BaseAudioContext so the live machine and the offline WAV render share one path.
 */
import { mulberry32, saturationCurve } from "./dsp";
import { getSampleBuffer, sampleLength } from "./samples";
import { DEFAULT_SOUNDS, findSound, sampleIdOf } from "./sounds";
import { audibleTracks } from "./timing";
import { TRACKS, TRACK_COUNT, type MasterParams, type Pattern, type TrackParams } from "./types";
import { VOICES } from "./voices";

export const NORMAL_LEVEL = 0.55;
export const ACCENT_LEVEL = 1;

export interface Chain {
  ctx: BaseAudioContext;
  /** One input per track. */
  trackIn: AudioNode[];
  /** Centre input for the drone and auditions; shares the tape warmth and reverb with the drums. */
  droneIn: AudioNode;
  /** Choke gain of the open hat that is still ringing, if any. */
  lastOpenHat: GainNode | null;
  applyMaster(m: MasterParams, smooth: boolean): void;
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

/** Plays an uploaded sample: Tune changes the playback speed, Decay fades it out early. */
function playSample(
  ctx: BaseAudioContext,
  out: AudioNode,
  buffer: AudioBuffer,
  t: number,
  rate: number,
  decay: number,
): void {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const env = ctx.createGain();
  env.gain.setValueAtTime(1, t);
  const natural = buffer.duration / rate;
  const len = sampleLength(buffer.duration, rate, decay);
  src.connect(env).connect(out);
  src.start(t);
  if (len < natural) {
    env.gain.setValueAtTime(1, t + len * 0.35);
    env.gain.exponentialRampToValueAtTime(0.001, t + len);
    env.gain.linearRampToValueAtTime(0, t + len + 0.01);
    src.stop(t + len + 0.02);
  }
}

/**
 * Plays one hit of a sound. Returns the choke gain for an open hat (so a closed hat can cut it),
 * else null.
 */
export function triggerVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  soundId: string,
  t: number,
  level: number,
  p: TrackParams,
): GainNode | null {
  if (p.volume <= 0.001) return null;
  const r = Math.pow(2, p.pitch / 12);
  const out = ctx.createGain();

  const sampleId = sampleIdOf(soundId);
  if (sampleId !== null) {
    const buffer = getSampleBuffer(sampleId);
    if (!buffer) return null;
    out.gain.value = level * p.volume * p.volume * 0.9;
    out.connect(dest);
    playSample(ctx, out, buffer, t, r, p.decay);
    return null;
  }

  const voice = VOICES[soundId];
  if (!voice) return null;
  out.gain.value = level * p.volume * p.volume * 1.3;
  let choke: GainNode | null = null;
  if (findSound(soundId)?.hat === "open") {
    choke = ctx.createGain();
    out.connect(choke).connect(dest);
  } else {
    out.connect(dest);
  }
  voice({ ctx, out, t, r, dm: Math.pow(3, 2 * p.decay - 1) });
  return choke;
}

/** Plays one hit into a track of the chain, handling hi-hat choking. */
export function triggerOnChain(
  chain: Chain,
  track: number,
  soundId: string,
  time: number,
  level: number,
  p: TrackParams,
): void {
  const dest = chain.trackIn[track];
  if (!dest) return;
  const hat = findSound(soundId)?.hat;
  if (hat && chain.lastOpenHat) {
    const g = chain.lastOpenHat.gain;
    g.setValueAtTime(1, time);
    g.linearRampToValueAtTime(0, time + 0.012);
    chain.lastOpenHat = null;
  }
  const choke = triggerVoice(chain.ctx, dest, soundId, time, level, p);
  if (hat === "open") chain.lastOpenHat = choke;
}

/** Schedules every sounding track of one step at `time`. */
export function scheduleStep(chain: Chain, pattern: Pattern, step: number, time: number): void {
  const audible = audibleTracks(pattern.tracks);
  for (let t = 0; t < TRACK_COUNT; t++) {
    const v = pattern.steps[t]?.[step] ?? 0;
    const p = pattern.tracks[t];
    const sound = pattern.sounds[t] ?? DEFAULT_SOUNDS[t];
    if (v === 0 || !p || !sound || !audible[t]) continue;
    triggerOnChain(chain, t, sound, time, v === 2 ? ACCENT_LEVEL : NORMAL_LEVEL, p);
  }
}
