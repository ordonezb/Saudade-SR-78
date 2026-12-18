import { useEffect, useState, type CSSProperties } from "react";

import { ExportDialog } from "@/components/drum/ExportDialog";
import { Knob } from "@/components/drum/Knob";
import { RotateOverlay } from "@/components/drum/RotateOverlay";
import { SamplePool } from "@/components/drum/SamplePool";
import { useDrumMachine } from "@/hooks/use-drum-machine";
import { APP_NAME, APP_TAGLINE } from "@/lib/drum/brand";
import { INTERVALS, NOTE_NAMES, type IntervalId } from "@/lib/drum/drone";
import { FACTORY_PRESETS } from "@/lib/drum/presets";
import {
  DEFAULT_SOUNDS,
  KITS,
  SOUNDS,
  SOUND_GROUPS,
  findSound,
  kitIdOf,
  sampleIdOf,
  sampleSoundId,
} from "@/lib/drum/sounds";
import { BPM_MAX, BPM_MIN, SWING_MAX } from "@/lib/drum/timing";
import { SIGNATURES, SIGNATURE_IDS, TRACKS, type StepValue } from "@/lib/drum/types";
import { lockLandscape } from "@/lib/orientation";

const STEP_STATE: Record<StepValue, string> = { 0: "off", 1: "on", 2: "accent" };
const percent = (v: number) => `${Math.round(v * 100)}%`;
const semitones = (v: number) => (v > 0 ? `+${v}` : String(v));

export function DrumMachine() {
  const m = useDrumMachine();
  const { pattern, master, drone, playing, currentStep } = m;
  const sig = SIGNATURES[pattern.signature];
  const stepIndexes = Array.from({ length: sig.steps }, (_, i) => i);
  const gridStyle = { "--n": sig.steps } as CSSProperties;

  const [exportOpen, setExportOpen] = useState(false);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const kitId = kitIdOf(pattern.sounds);

  // On phones, ask for landscape on the first touch and whenever fullscreen starts.
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const onTouch = () => void lockLandscape(false);
    const onFullscreen = () => {
      if (document.fullscreenElement) void lockLandscape(false);
    };
    window.addEventListener("pointerdown", onTouch, { once: true });
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      window.removeEventListener("pointerdown", onTouch);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, []);
  const [bpmText, setBpmText] = useState(String(pattern.bpm));
  useEffect(() => setBpmText(String(pattern.bpm)), [pattern.bpm]);

  const commitBpm = () => {
    const n = Number(bpmText);
    if (bpmText.trim() !== "" && Number.isFinite(n)) m.setBpm(n);
    else setBpmText(String(pattern.bpm));
  };

  // Spacebar starts and stops, except while typing or with a panel open.
  const { togglePlay } = m;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || exportOpen || samplesOpen) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || el?.isContentEditable) {
        if ((el as HTMLInputElement).type !== "range") return;
      }
      e.preventDefault();
      togglePlay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, exportOpen, samplesOpen]);

  const beat =
    currentStep < 0
      ? "-.-"
      : `${Math.floor(currentStep / sig.group) + 1}.${(currentStep % sig.group) + 1}`;

  return (
    <main className="room">
      <h1 className="sr-only">{APP_NAME} — vintage drum machine</h1>
      <div className="machine">
        <div className="wood" data-side="left" aria-hidden="true" />
        <div className="chassis">
          {/* ---------------- top: brand, display, transport ---------------- */}
          <header className="machine-top flex flex-wrap items-center gap-x-5 gap-y-3 compact:gap-x-3 compact:gap-y-1.5">
            <div className="flex flex-col gap-1.5">
              <div className="brand-stripes compact:hidden" aria-hidden="true">
                <span style={{ background: "var(--cap-red)" }} />
                <span style={{ background: "var(--cap-orange)" }} />
                <span style={{ background: "var(--cap-yellow)" }} />
                <span style={{ background: "var(--cap-cream)" }} />
              </div>
              <div className="brand text-xl sm:text-2xl compact:text-sm">{APP_NAME}</div>
              <div className="silk compact:hidden">{APP_TAGLINE}</div>
            </div>

            <div className="led-display order-last w-full min-w-0 flex-1 sm:order-none sm:w-auto">
              <div className="led-cell">
                <span className="led-cell-label">TEMPO</span>
                <span className="led-value" data-testid="display-bpm">
                  {String(pattern.bpm).padStart(3, "0")}
                </span>
              </div>
              <div className="led-cell">
                <span className="led-cell-label">METER</span>
                <span className="led-value">{pattern.signature}</span>
              </div>
              <div className="led-cell">
                <span className="led-cell-label">BEAT</span>
                <span className="led-value">{beat}</span>
              </div>
              <div className="led-cell flex-1">
                <span className="led-cell-label">PATTERN</span>
                <span className="led-value" data-size="sm">
                  {(pattern.name || "Untitled").toUpperCase()}
                  {m.isSaved ? "" : " *"}
                </span>
              </div>
            </div>

            <div className="ml-auto flex items-center gap-3 compact:gap-2">
              <button
                type="button"
                className="hw-btn"
                data-size="lg"
                data-tone={playing ? "red" : "orange"}
                data-down={playing}
                aria-pressed={playing}
                onClick={m.togglePlay}
                title="Spacebar"
              >
                <span className="lamp" data-on={playing} />
                {playing ? "Stop" : "Play"}
              </button>
              <button
                type="button"
                className="hw-btn"
                data-size="lg"
                data-tone="dark"
                onClick={() => setSamplesOpen(true)}
              >
                Samples
              </button>
              <button
                type="button"
                className="hw-btn"
                data-size="lg"
                data-tone="dark"
                onClick={() => setExportOpen(true)}
              >
                Export
              </button>
            </div>
          </header>

          {/* ---------------- control strip ---------------- */}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1.5fr)_auto_auto_minmax(0,1.5fr)]">
            <section className="module col-span-2 flex items-center gap-3 lg:col-span-1 compact:col-span-1">
              <span className="silk module-title">Tempo</span>
              <input
                className="hw-field w-16 text-center"
                inputMode="numeric"
                aria-label="BPM"
                value={bpmText}
                onChange={(e) => setBpmText(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
                onBlur={commitBpm}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
              <input
                type="range"
                className="hw-slider min-w-0 flex-1"
                aria-label="Tempo"
                min={BPM_MIN}
                max={BPM_MAX}
                step={1}
                value={pattern.bpm}
                onChange={(e) => m.setBpm(Number(e.target.value))}
              />
              <button type="button" className="hw-btn" data-tone="yellow" onClick={m.tap}>
                Tap
              </button>
            </section>

            <section className="module flex items-center gap-4">
              <span className="silk module-title">Meter &amp; groove</span>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Time signature">
                {SIGNATURE_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={pattern.signature === id}
                    className="hw-btn"
                    data-size="xs"
                    data-tone={pattern.signature === id ? "orange" : "dark"}
                    data-down={pattern.signature === id}
                    onClick={() => m.setSignature(id)}
                  >
                    {id}
                  </button>
                ))}
              </div>
              <Knob
                label="Swing"
                value={pattern.swing}
                min={0}
                max={SWING_MAX}
                step={1}
                defaultValue={0}
                onChange={m.setSwing}
                format={(v) => `${v}%`}
                tone="orange"
                showLabel
              />
            </section>

            <section className="module flex items-center justify-around gap-4">
              <span className="silk module-title">Master</span>
              <Knob
                label="Volume"
                value={master.volume}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.8}
                onChange={(v) => m.setMaster({ volume: v })}
                format={percent}
                showLabel
              />
              <Knob
                label="Tape warmth"
                value={master.warmth}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.35}
                onChange={(v) => m.setMaster({ warmth: v })}
                format={percent}
                showLabel
              />
              <Knob
                label="Reverb"
                value={master.reverb}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.25}
                onChange={(v) => m.setMaster({ reverb: v })}
                format={percent}
                showLabel
              />
            </section>

            <section className="module col-span-2 flex flex-col justify-center gap-2 lg:col-span-1 compact:col-span-1">
              <span className="silk module-title">Pattern memory</span>
              <div className="flex gap-2">
                <select
                  className="hw-field min-w-0 flex-1"
                  aria-label="Load pattern"
                  value={m.isSaved ? pattern.id : ""}
                  onChange={(e) => m.loadPattern(e.target.value)}
                >
                  {!m.isSaved && <option value="">— unsaved —</option>}
                  <optgroup label="Factory">
                    {FACTORY_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                  {m.userPatterns.length > 0 && (
                    <optgroup label="My patterns">
                      {m.userPatterns.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <input
                  className="hw-field min-w-0 flex-1"
                  aria-label="Pattern name"
                  placeholder="Name"
                  maxLength={40}
                  value={pattern.name}
                  onChange={(e) => m.setName(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="hw-btn" data-size="xs" onClick={m.savePattern}>
                  &nbsp;Save&nbsp;
                </button>
                <button
                  type="button"
                  className="hw-btn"
                  data-size="xs"
                  onClick={m.duplicatePattern}
                >
                  &nbsp;Duplicate&nbsp;
                </button>
                <button
                  type="button"
                  className="hw-btn"
                  data-size="xs"
                  data-tone="red"
                  disabled={pattern.factory || !m.isSaved}
                  title={pattern.factory ? "Factory patterns can't be deleted" : undefined}
                  onClick={m.deletePattern}
                >
                  &nbsp;Delete&nbsp;
                </button>
                <span className="flex-1" />
                <button
                  type="button"
                  className="hw-btn"
                  data-size="xs"
                  data-tone="yellow"
                  onClick={m.randomize}
                >
                  &nbsp;Random&nbsp;
                </button>
                <button
                  type="button"
                  className="hw-btn"
                  data-size="xs"
                  data-tone="dark"
                  onClick={m.clear}
                >
                  &nbsp;Clear&nbsp;
                </button>
              </div>
            </section>
          </div>

          {/* ---------------- analog drone ---------------- */}
          <section
            className="module flex flex-wrap items-center gap-x-5 gap-y-3"
            aria-label="Analog drone"
          >
            <span className="silk module-title">Analog drone</span>
            <div className="flex items-center gap-2.5">
              <span className="lamp" data-color="amber" data-on={drone.on} />
              <button
                type="button"
                role="switch"
                aria-checked={drone.on}
                aria-label="Drone"
                className="hw-switch"
                onClick={() => m.setDrone({ on: !drone.on })}
              >
                <span className="hw-switch-lever" />
              </button>
              <span className="silk w-6">{drone.on ? "On" : "Off"}</span>
            </div>

            <div className="flex items-center gap-2">
              <span className="silk" data-lit={drone.mode === "warm"}>
                Warm
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={drone.mode === "cello"}
                aria-label="Cello drone sound"
                title="Drone sound: warm or bowed cello"
                className="hw-switch"
                onClick={() => m.setDrone({ mode: drone.mode === "cello" ? "warm" : "cello" })}
              >
                <span className="hw-switch-lever" />
              </button>
              <span className="silk" data-lit={drone.mode === "cello"}>
                Cello
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="silk">Root</span>
              <select
                className="hw-field"
                aria-label="Drone root note"
                value={drone.root}
                onChange={(e) => m.setDrone({ root: Number(e.target.value) })}
              >
                {NOTE_NAMES.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
              </select>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Drone octave">
                {([2, 3] as const).map((o) => (
                  <button
                    key={o}
                    type="button"
                    role="radio"
                    aria-checked={drone.octave === o}
                    className="hw-btn"
                    data-size="xs"
                    data-tone={drone.octave === o ? "orange" : "dark"}
                    data-down={drone.octave === o}
                    onClick={() => m.setDrone({ octave: o })}
                  >
                    &nbsp;Oct {o}&nbsp;
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="silk">Harmony</span>
              <button
                type="button"
                className="hw-btn"
                data-size="xs"
                data-tone={drone.voice2 ? "yellow" : "dark"}
                data-down={drone.voice2}
                aria-pressed={drone.voice2}
                aria-label="Harmony voice"
                onClick={() => m.setDrone({ voice2: !drone.voice2 })}
              >
                &nbsp;{drone.voice2 ? "On" : "Off"}&nbsp;
              </button>
              <select
                className="hw-field"
                aria-label="Harmony interval"
                value={drone.interval}
                disabled={!drone.voice2}
                onChange={(e) => m.setDrone({ interval: e.target.value as IntervalId })}
              >
                {INTERVALS.map((iv) => (
                  <option key={iv.id} value={iv.id}>
                    {iv.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="ml-auto flex items-center gap-5">
              <div className="flex items-center gap-2">
                <span className="silk">Tone</span>
                <Knob
                  label="Drone tone"
                  size="sm"
                  tone="orange"
                  value={drone.tone}
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={0.45}
                  onChange={(v) => m.setDrone({ tone: v })}
                  format={percent}
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="silk">Level</span>
                <Knob
                  label="Drone volume"
                  size="sm"
                  value={drone.volume}
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={0.5}
                  onChange={(v) => m.setDrone({ volume: v })}
                  format={percent}
                />
              </div>
            </div>
          </section>

          {/* ---------------- sequencer ---------------- */}
          <section className="module" aria-label="Sequencer">
            <span className="silk module-title">Rhythm · click a step: off → on → accent</span>
            <div className="mb-1 flex items-center gap-2">
              <span className="silk">Kit</span>
              <select
                className="hw-field"
                aria-label="Kit preset"
                value={kitId ?? ""}
                onChange={(e) => m.loadKit(e.target.value)}
              >
                {kitId === null && <option value="">— custom —</option>}
                {KITS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="track-row seq-head">
              <div className="track-controls silk text-center">
                <span className="seq-head-sound text-left">Sound</span>
                <span>M</span>
                <span>S</span>
                <span>Vol</span>
                <span>Tune</span>
                <span>Decay</span>
              </div>
              <div className="steps" style={gridStyle} aria-hidden="true">
                {stepIndexes.map((i) => (
                  <span
                    key={i}
                    className="step-num"
                    data-start={i % sig.group === 0}
                    data-play={currentStep === i}
                  >
                    {i + 1}
                  </span>
                ))}
              </div>
            </div>

            {TRACKS.map((track, t) => {
              const params = pattern.tracks[t];
              const row = pattern.steps[t];
              if (!params || !row) return null;
              const sound = pattern.sounds[t] ?? DEFAULT_SOUNDS[t] ?? "";
              const sampleId = sampleIdOf(sound);
              const known =
                sampleId === null
                  ? findSound(sound) !== undefined
                  : m.samples.some((s) => s.id === sampleId);
              return (
                <div className="track-row" key={track.id}>
                  <div className="track-controls">
                    <button
                      type="button"
                      className="hw-btn track-preview"
                      data-size="xs"
                      data-tone="dark"
                      aria-label={`Play ${track.name}`}
                      title="Hear this sound"
                      onClick={() => m.preview(t)}
                    >
                      <span className="font-display text-led-amber">{track.short}</span>
                    </button>
                    <select
                      className="hw-field track-sound"
                      aria-label={`${track.name} sound`}
                      value={sound}
                      onChange={(e) => m.setSound(t, e.target.value)}
                    >
                      {!known && <option value={sound}>Missing sample</option>}
                      {SOUND_GROUPS.map((g) => (
                        <optgroup key={g.category} label={g.label}>
                          {SOUNDS.filter((d) => d.category === g.category).map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      {m.samples.length > 0 && (
                        <optgroup label="Custom Samples">
                          {m.samples.map((smp) => (
                            <option key={smp.id} value={sampleSoundId(smp.id)}>
                              {smp.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <button
                      type="button"
                      className="hw-btn"
                      data-size="xs"
                      data-tone={params.mute ? "red" : "dark"}
                      data-down={params.mute}
                      aria-pressed={params.mute}
                      aria-label={`Mute ${track.name}`}
                      onClick={() => m.setTrack(t, { mute: !params.mute })}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      className="hw-btn"
                      data-size="xs"
                      data-tone={params.solo ? "yellow" : "dark"}
                      data-down={params.solo}
                      aria-pressed={params.solo}
                      aria-label={`Solo ${track.name}`}
                      onClick={() => m.setTrack(t, { solo: !params.solo })}
                    >
                      S
                    </button>
                    <div className="knob-slot">
                      <Knob
                        label={`${track.name} volume`}
                        size="sm"
                        value={params.volume}
                        min={0}
                        max={1}
                        step={0.01}
                        defaultValue={track.defaultVolume}
                        onChange={(v) => m.setTrack(t, { volume: v })}
                        format={percent}
                      />
                    </div>
                    <div className="knob-slot">
                      <Knob
                        label={`${track.name} pitch`}
                        size="sm"
                        tone="orange"
                        value={params.pitch}
                        min={-12}
                        max={12}
                        step={1}
                        defaultValue={0}
                        onChange={(v) => m.setTrack(t, { pitch: v })}
                        format={semitones}
                      />
                    </div>
                    <div className="knob-slot">
                      <Knob
                        label={`${track.name} decay`}
                        size="sm"
                        value={params.decay}
                        min={0}
                        max={1}
                        step={0.01}
                        defaultValue={0.5}
                        onChange={(v) => m.setTrack(t, { decay: v })}
                        format={percent}
                      />
                    </div>
                  </div>
                  <div className="steps" style={gridStyle}>
                    {stepIndexes.map((i) => {
                      const v = row[i] ?? 0;
                      return (
                        <button
                          key={i}
                          type="button"
                          className="step"
                          data-v={v}
                          data-g={Math.floor(i / sig.group) % 4}
                          data-start={i % sig.group === 0}
                          data-play={currentStep === i}
                          aria-label={`${track.name} step ${i + 1}: ${STEP_STATE[v]}`}
                          onClick={() => m.toggleStep(t, i)}
                        >
                          <span className="step-led" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>

          <footer className="silk flex flex-wrap justify-between gap-x-6 gap-y-1 px-1">
            <span>Space: play / stop</span>
            <span>Knobs: drag up / down · double-click to reset</span>
            <span>Analog synthesis · plus your own samples</span>
          </footer>
        </div>
        <div className="wood" data-side="right" aria-hidden="true" />
      </div>

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        pattern={pattern}
        master={master}
        drone={drone}
      />
      <SamplePool
        open={samplesOpen}
        onOpenChange={setSamplesOpen}
        samples={m.samples}
        onAdd={m.addSamples}
        onRename={m.renameSample}
        onDelete={m.removeSample}
        onPreview={m.auditionSample}
      />
      <RotateOverlay />
    </main>
  );
}
