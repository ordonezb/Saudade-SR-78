import { buildChain, scheduleStep } from "./audio";
import { APP_NAME } from "./brand";
import { createDrone, type DroneParams } from "./drone";
import { soundMidi } from "./sounds";
import { audibleTracks, stepDuration, swingFraction, swingOffset } from "./timing";
import { SIGNATURES, TRACKS, TRACK_COUNT, type MasterParams, type Pattern } from "./types";

export const BAR_CHOICES = [1, 2, 4, 8] as const;
export const EXPORT_SAMPLE_RATE = 44100;
/** Extra time rendered after the loop so reverb and decays can ring out. */
const TAIL_SECONDS = 2.5;

const CROSSFADE_SECONDS = 1.5;
const FADE_POINTS = 64;
/** Equal-power fades, so the drone keeps its loudness through the crossfade. */
const FADE_IN = Float32Array.from({ length: FADE_POINTS }, (_, i) =>
  Math.sin((Math.PI / 2) * (i / (FADE_POINTS - 1))),
);
const FADE_OUT = Float32Array.from({ length: FADE_POINTS }, (_, i) =>
  Math.cos((Math.PI / 2) * (i / (FADE_POINTS - 1))),
);

export function loopSeconds(pattern: Pattern, bars: number): number {
  return bars * SIGNATURES[pattern.signature].steps * stepDuration(pattern.bpm);
}

// ------------------------------------------------------------------- WAV

/**
 * Cuts the render to exactly one loop and mixes whatever rang past the end back
 * onto the start, so the loop repeats without a gap or a chopped tail.
 */
export function foldTail(data: Float32Array, loopLength: number): Float32Array {
  const out = new Float32Array(loopLength);
  if (loopLength <= 0) return out;
  for (let i = 0; i < data.length; i++) {
    const v = data[i] ?? 0;
    const j = i % loopLength;
    out[j] = (out[j] ?? 0) + v;
  }
  return out;
}

/** 16-bit PCM WAV. Scales down only if the mix would clip. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  const numChannels = channels.length;
  const frames = channels[0]?.length ?? 0;
  let peak = 0;
  for (const ch of channels)
    for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i] ?? 0));
  const scale = peak > 0.98 ? 0.98 / peak : 1;

  const dataBytes = frames * numChannels * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (const ch of channels) {
      const s = Math.max(-1, Math.min(1, (ch[i] ?? 0) * scale));
      view.setInt16(offset, Math.round(s * 32767), true);
      offset += 2;
    }
  }
  return buffer;
}

/** Renders the pattern through the same sound chain as live playback. */
export async function renderWav(
  pattern: Pattern,
  master: MasterParams,
  bars: number,
  /** Pass the drone settings to mix the drone into the loop; null for drums only. */
  drone: DroneParams | null = null,
): Promise<Blob> {
  const sr = EXPORT_SAMPLE_RATE;
  const n = SIGNATURES[pattern.signature].steps;
  const dur = stepDuration(pattern.bpm);
  const loopLength = Math.round(loopSeconds(pattern, bars) * sr);
  const ctx = new OfflineAudioContext(2, loopLength + Math.ceil(TAIL_SECONDS * sr), sr);
  const chain = buildChain(ctx, ctx.destination, master);

  for (let bar = 0; bar < bars; bar++) {
    for (let step = 0; step < n; step++) {
      const time = (bar * n + step) * dur + swingOffset(step, pattern.swing, dur);
      scheduleStep(chain, pattern, step, time);
    }
  }

  if (drone) {
    // The drone fades in at the start and out just past the loop end; folding the tail
    // back onto the start turns the two fades into a crossfade, so the loop point is smooth.
    const loopSec = loopLength / sr;
    const fade = Math.min(CROSSFADE_SECONDS, loopSec / 2);
    const nodes = createDrone(ctx, chain.droneIn, drone, 0);
    nodes.gate.gain.setValueCurveAtTime(FADE_IN, 0, fade);
    nodes.gate.gain.setValueCurveAtTime(FADE_OUT, loopSec, fade);
  }

  const rendered = await ctx.startRendering();
  const channels = [0, 1].map((ch) => foldTail(rendered.getChannelData(ch), loopLength));
  return new Blob([encodeWav(channels, sr)], { type: "audio/wav" });
}

// ------------------------------------------------------------------ MIDI

export const MIDI_PPQ = 480;
const TICKS_PER_STEP = MIDI_PPQ / 4;
const NOTE_TICKS = 55;
const VELOCITY_NORMAL = 88;
const VELOCITY_ACCENT = 122;

function varLen(value: number): number[] {
  const bytes = [value & 0x7f];
  let v = value >> 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

/** A single-track Standard MIDI File on the General MIDI drum channel (10). */
export function buildMidi(pattern: Pattern, bars: number): Uint8Array<ArrayBuffer> {
  const sig = SIGNATURES[pattern.signature];
  const n = sig.steps;
  const audible = audibleTracks(pattern.tracks);
  const events: { tick: number; order: number; bytes: number[] }[] = [];

  for (let bar = 0; bar < bars; bar++) {
    for (let step = 0; step < n; step++) {
      const tick =
        (bar * n + step) * TICKS_PER_STEP +
        Math.round(swingFraction(step, pattern.swing) * TICKS_PER_STEP);
      for (let t = 0; t < TRACK_COUNT; t++) {
        const v = pattern.steps[t]?.[step] ?? 0;
        const def = TRACKS[t];
        if (v === 0 || !def || !audible[t]) continue;
        const velocity = v === 2 ? VELOCITY_ACCENT : VELOCITY_NORMAL;
        const note = soundMidi(pattern.sounds[t], def.midi);
        events.push({ tick, order: 1, bytes: [0x99, note, velocity] });
        events.push({ tick: tick + NOTE_TICKS, order: 0, bytes: [0x89, note, 0] });
      }
    }
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const track: number[] = [];
  const name = Array.from(`${APP_NAME} - ${pattern.name}`)
    .map((c) => c.charCodeAt(0))
    .filter((c) => c >= 32 && c < 127);
  track.push(0, 0xff, 0x03, ...varLen(name.length), ...name);
  const usPerQuarter = Math.round(60_000_000 / pattern.bpm);
  track.push(
    0,
    0xff,
    0x51,
    0x03,
    (usPerQuarter >> 16) & 0xff,
    (usPerQuarter >> 8) & 0xff,
    usPerQuarter & 0xff,
  );
  track.push(0, 0xff, 0x58, 0x04, sig.numerator, sig.denominatorPow, 24, 8);

  let last = 0;
  for (const e of events) {
    track.push(...varLen(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  const endTick = bars * n * TICKS_PER_STEP;
  track.push(...varLen(Math.max(0, endTick - last)), 0xff, 0x2f, 0x00);

  const header = [
    0x4d,
    0x54,
    0x68,
    0x64,
    0,
    0,
    0,
    6,
    0,
    0,
    0,
    1,
    (MIDI_PPQ >> 8) & 0xff,
    MIDI_PPQ & 0xff,
  ];
  const len = track.length;
  const trackHeader = [
    0x4d,
    0x54,
    0x72,
    0x6b,
    (len >>> 24) & 0xff,
    (len >>> 16) & 0xff,
    (len >>> 8) & 0xff,
    len & 0xff,
  ];
  return new Uint8Array([...header, ...trackHeader, ...track]);
}

// ------------------------------------------------------------- downloads

export function exportFileName(pattern: Pattern, bars: number, ext: "wav" | "mid"): string {
  const slug =
    pattern.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "pattern";
  const sig = pattern.signature.replace("/", "-");
  return `${slug}_${pattern.bpm}bpm_${sig}_${bars}bar${bars > 1 ? "s" : ""}.${ext}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
