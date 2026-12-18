import {
  ACCENT_LEVEL,
  buildChain,
  scheduleStep,
  triggerOnChain,
  triggerVoice,
  type Chain,
} from "./audio";
import { createDrone, type DroneNodes, type DroneParams } from "./drone";
import { DEFAULT_SOUNDS } from "./sounds";
import { stepDuration, swingOffset } from "./timing";
import { SIGNATURES, type MasterParams, type Pattern } from "./types";

export interface EngineState {
  pattern: Pattern;
  master: MasterParams;
  drone: DroneParams;
}

/** How often the scheduler wakes up (ms). */
const TICK_MS = 25;
/** How far ahead of the audio clock notes are scheduled (s). */
const SCHEDULE_AHEAD = 0.12;
/** Background tabs throttle timers to about once a second. */
const SCHEDULE_AHEAD_HIDDEN = 1.6;

/**
 * Live playback. Notes are placed on the audio clock (AudioContext.currentTime)
 * a little ahead of time, so timing never depends on JavaScript timers.
 */
export class DrumEngine {
  playing = false;
  private readonly getState: () => EngineState;
  private ctx: AudioContext | null = null;
  private chain: Chain | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private queue: { step: number; time: number }[] = [];
  private drone: DroneNodes | null = null;

  constructor(getState: () => EngineState) {
    this.getState = getState;
  }

  /** Creates the audio context on first use and wakes it up. Call from a user gesture. */
  private ensure(): { ctx: AudioContext; chain: Chain } {
    if (!this.ctx || !this.chain) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor({ latencyHint: "interactive" });
      this.chain = buildChain(this.ctx, this.ctx.destination, this.getState().master);
    }
    if (this.ctx.state !== "running") void this.ctx.resume();
    return { ctx: this.ctx, chain: this.chain };
  }

  start(): void {
    const { ctx } = this.ensure();
    this.stop();
    this.stepIndex = 0;
    this.nextStepTime = ctx.currentTime + 0.06;
    this.playing = true;
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.playing = false;
    this.queue = [];
  }

  private tick(): void {
    const ctx = this.ctx;
    const chain = this.chain;
    if (!ctx || !chain || !this.playing) return;
    const now = ctx.currentTime;
    // If the clock ran past us (suspended tab), pick up from now instead of bursting.
    if (this.nextStepTime < now - 0.05) this.nextStepTime = now + 0.02;
    const ahead =
      typeof document !== "undefined" && document.hidden ? SCHEDULE_AHEAD_HIDDEN : SCHEDULE_AHEAD;
    while (this.nextStepTime < now + ahead) {
      const { pattern } = this.getState();
      const n = SIGNATURES[pattern.signature].steps;
      if (this.stepIndex >= n) this.stepIndex = 0;
      const dur = stepDuration(pattern.bpm);
      const time = this.nextStepTime + swingOffset(this.stepIndex, pattern.swing, dur);
      scheduleStep(chain, pattern, this.stepIndex, time);
      this.queue.push({ step: this.stepIndex, time });
      this.nextStepTime += dur;
      this.stepIndex = (this.stepIndex + 1) % n;
    }
  }

  /** The step that is sounding right now, or null if it has not changed since the last call. */
  pollStep(): number | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const now = ctx.currentTime;
    let step: number | null = null;
    while (this.queue.length > 0) {
      const head = this.queue[0];
      if (!head || head.time > now) break;
      step = head.step;
      this.queue.shift();
    }
    return step;
  }

  /** Auditions one track, with its own sound or one that is about to be loaded on it. */
  preview(track: number, soundId?: string): void {
    const { ctx, chain } = this.ensure();
    const { pattern } = this.getState();
    const p = pattern.tracks[track];
    const sound = soundId ?? pattern.sounds[track] ?? DEFAULT_SOUNDS[track];
    if (p && sound) triggerOnChain(chain, track, sound, ctx.currentTime + 0.005, ACCENT_LEVEL, p);
  }

  /** Plays a sound on its own, in the centre, as it is before any track settings. */
  audition(soundId: string): void {
    const { ctx, chain } = this.ensure();
    triggerVoice(chain.ctx, chain.droneIn, soundId, ctx.currentTime + 0.005, ACCENT_LEVEL, {
      volume: 0.8,
      pitch: 0,
      decay: 0.5,
      mute: false,
      solo: false,
    });
  }

  private releaseDrone(fade: number): void {
    if (!this.drone || !this.ctx) return;
    const now = this.ctx.currentTime;
    const g = this.drone.gate.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + fade);
    this.drone.stop(now + fade + 0.1);
    this.drone = null;
  }

  /** Switches the drone on or off and follows its controls. Turning it on needs a user gesture. */
  setDrone(d: DroneParams): void {
    if (d.on) {
      const { ctx, chain } = this.ensure();
      // WARM and CELLO are different circuits: crossfade to a new one.
      if (this.drone && this.drone.mode !== d.mode) this.releaseDrone(0.25);
      if (!this.drone) {
        const now = ctx.currentTime;
        this.drone = createDrone(ctx, chain.droneIn, d, now);
        this.drone.gate.gain.setValueAtTime(0, now);
        this.drone.gate.gain.linearRampToValueAtTime(1, now + 0.5);
      } else {
        this.drone.update(d, true);
      }
    } else {
      this.releaseDrone(0.4);
    }
  }

  applyMaster(m: MasterParams): void {
    this.chain?.applyMaster(m, true);
  }

  dispose(): void {
    this.stop();
    this.drone = null;
    void this.ctx?.close();
    this.ctx = null;
    this.chain = null;
  }
}
