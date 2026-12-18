import { MAX_STEPS, TRACKS, type Pattern, type StepValue, type TrackParams } from "./types";

export const BPM_MIN = 40;
export const BPM_MAX = 220;
export const SWING_MAX = 75;

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 120;
  return clamp(Math.round(bpm), BPM_MIN, BPM_MAX);
}

export function clampSwing(swing: number): number {
  if (!Number.isFinite(swing)) return 0;
  return clamp(Math.round(swing), 0, SWING_MAX);
}

/** Length of one step (a sixteenth note) in seconds. BPM counts quarter notes. */
export function stepDuration(bpm: number): number {
  return 60 / bpm / 4;
}

/**
 * How far an off-beat sixteenth is pushed late, as a fraction of a step.
 * 0% is straight, 50% is a triplet shuffle, 75% is the hardest (dotted) swing.
 */
export function swingFraction(stepIndex: number, swing: number): number {
  if (stepIndex % 2 === 0) return 0;
  return (clamp(swing, 0, SWING_MAX) / 100) * (2 / 3);
}

export function swingOffset(stepIndex: number, swing: number, stepDur: number): number {
  return swingFraction(stepIndex, swing) * stepDur;
}

/** Off -> Normal -> Accent -> Off */
export function cycleStep(v: StepValue): StepValue {
  return ((v + 1) % 3) as StepValue;
}

export function emptyRow(): StepValue[] {
  return new Array<StepValue>(MAX_STEPS).fill(0);
}

export function emptySteps(): StepValue[][] {
  return TRACKS.map(() => emptyRow());
}

export function defaultTracks(): TrackParams[] {
  return TRACKS.map((t) => ({
    volume: t.defaultVolume,
    pitch: 0,
    decay: 0.5,
    mute: false,
    solo: false,
  }));
}

/** Which tracks sound: if any track is soloed only soloed tracks play; muted tracks never play. */
export function audibleTracks(tracks: readonly TrackParams[]): boolean[] {
  const anySolo = tracks.some((t) => t.solo);
  return tracks.map((t) => !t.mute && (!anySolo || t.solo));
}

/** BPM from tap times (ms). Needs two taps; a gap over 2s starts a new count. */
export function tapTempo(times: readonly number[]): number | null {
  const recent: number[] = [];
  for (let i = times.length - 1; i >= 0 && recent.length < 5; i--) {
    const t = times[i];
    const next = recent[0];
    if (t === undefined) break;
    if (next !== undefined && next - t > 2000) break;
    recent.unshift(t);
  }
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (recent.length < 2 || first === undefined || last === undefined) return null;
  const avg = (last - first) / (recent.length - 1);
  if (avg <= 0) return null;
  return clampBpm(60000 / avg);
}

export function clonePattern(p: Pattern): Pattern {
  return {
    ...p,
    steps: p.steps.map((r) => [...r]),
    tracks: p.tracks.map((t) => ({ ...t })),
    sounds: [...p.sounds],
  };
}
