import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { DEFAULT_DRONE, type DroneParams } from "@/lib/drum/drone";
import { DrumEngine } from "@/lib/drum/engine";
import { DEFAULT_PATTERN, FACTORY_PRESETS } from "@/lib/drum/presets";
import { generateRandom } from "@/lib/drum/random";
import {
  addSample,
  deleteSample,
  loadSamplePool,
  renameSample as renameStoredSample,
  SAMPLE_NAME_MAX,
  type SampleInfo,
} from "@/lib/drum/samples";
import { DEFAULT_SOUNDS, KITS, sampleSoundId } from "@/lib/drum/sounds";
import {
  loadDrone,
  loadMaster,
  loadUserPatterns,
  newPatternId,
  saveDrone,
  saveMaster,
  saveUserPatterns,
} from "@/lib/drum/storage";
import {
  clampBpm,
  clampSwing,
  clonePattern,
  cycleStep,
  emptySteps,
  tapTempo,
} from "@/lib/drum/timing";
import {
  DEFAULT_MASTER,
  type MasterParams,
  type Pattern,
  type SignatureId,
  type TrackParams,
} from "@/lib/drum/types";

export function useDrumMachine() {
  const [pattern, setPattern] = useState<Pattern>(() => clonePattern(DEFAULT_PATTERN));
  const [master, setMasterState] = useState<MasterParams>(DEFAULT_MASTER);
  const [drone, setDroneState] = useState<DroneParams>(DEFAULT_DRONE);
  const [userPatterns, setUserPatterns] = useState<Pattern[]>([]);
  const [samples, setSamples] = useState<SampleInfo[]>([]);
  const [playing, setPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(-1);

  const stateRef = useRef({ pattern, master, drone });
  stateRef.current = { pattern, master, drone };
  const engineRef = useRef<DrumEngine | null>(null);
  const tapsRef = useRef<number[]>([]);

  const engine = useCallback(() => {
    engineRef.current ??= new DrumEngine(() => stateRef.current);
    return engineRef.current;
  }, []);

  // Saved patterns and master settings live in this browser.
  useEffect(() => {
    setUserPatterns(loadUserPatterns());
    const m = loadMaster();
    if (m) setMasterState(m);
    const d = loadDrone();
    if (d) setDroneState(d);
    // Uploaded samples are kept in this browser's IndexedDB.
    let alive = true;
    loadSamplePool()
      .then((list) => {
        if (alive) setSamples(list);
      })
      .catch(() => {
        // storage unavailable: the pool simply starts empty
      });
    return () => {
      alive = false;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Light the step that is sounding, read from the audio clock.
  useEffect(() => {
    if (!playing) {
      setCurrentStep(-1);
      return;
    }
    let raf = 0;
    const loop = () => {
      const s = engineRef.current?.pollStep();
      if (s !== null && s !== undefined) setCurrentStep(s);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const togglePlay = useCallback(() => {
    const e = engine();
    if (e.playing) {
      e.stop();
      setPlaying(false);
    } else {
      e.start();
      setPlaying(true);
    }
  }, [engine]);

  const preview = useCallback((track: number) => engine().preview(track), [engine]);

  const toggleStep = useCallback(
    (track: number, step: number) => {
      const current = stateRef.current.pattern.steps[track]?.[step] ?? 0;
      const next = cycleStep(current);
      setPattern((p) => ({
        ...p,
        steps: p.steps.map((row, t) =>
          t === track ? row.map((v, s) => (s === step ? next : v)) : row,
        ),
      }));
      if (next !== 0 && !engine().playing) engine().preview(track);
    },
    [engine],
  );

  const setTrack = useCallback((track: number, patch: Partial<TrackParams>) => {
    setPattern((p) => ({
      ...p,
      tracks: p.tracks.map((t, i) => (i === track ? { ...t, ...patch } : t)),
    }));
  }, []);

  /** Loads another sound on a track and lets you hear it. */
  const setSound = useCallback(
    (track: number, soundId: string) => {
      setPattern((p) => ({ ...p, sounds: p.sounds.map((s, i) => (i === track ? soundId : s)) }));
      if (!engine().playing) engine().preview(track, soundId);
    },
    [engine],
  );

  /** Loads a kit: one coherent sound per track. Steps and knobs stay as they are. */
  const loadKit = useCallback((kitId: string) => {
    const kit = KITS.find((k) => k.id === kitId);
    if (kit) setPattern((p) => ({ ...p, sounds: [...kit.sounds] }));
  }, []);

  const addSamples = useCallback(async (files: File[]) => {
    const added: SampleInfo[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        added.push(await addSample(file, newPatternId()));
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : "could not be added"}`);
      }
    }
    if (added.length > 0) {
      setSamples((list) => [...list, ...added]);
      toast.success(
        added.length === 1 ? `Added "${added[0]?.name ?? ""}"` : `Added ${added.length} samples`,
      );
    }
    for (const message of failed) toast.error(message);
  }, []);

  const renameSample = useCallback((id: string, name: string) => {
    const clean = name.trim().slice(0, SAMPLE_NAME_MAX);
    if (!clean) return;
    setSamples((list) => list.map((s) => (s.id === id ? { ...s, name: clean } : s)));
    renameStoredSample(id, clean).catch(() => {
      toast.error("Couldn't save the new name in this browser.");
    });
  }, []);

  const removeSample = useCallback((id: string) => {
    const soundId = sampleSoundId(id);
    setSamples((list) => list.filter((s) => s.id !== id));
    // Tracks that were playing it go back to their original sound.
    setPattern((p) =>
      p.sounds.includes(soundId)
        ? { ...p, sounds: p.sounds.map((s, i) => (s === soundId ? (DEFAULT_SOUNDS[i] ?? s) : s)) }
        : p,
    );
    deleteSample(id).catch(() => {
      toast.error("Couldn't delete the sample from this browser.");
    });
  }, []);

  const auditionSample = useCallback(
    (id: string) => engine().audition(sampleSoundId(id)),
    [engine],
  );

  const setBpm = useCallback((bpm: number) => {
    setPattern((p) => ({ ...p, bpm: clampBpm(bpm) }));
  }, []);

  const setSwing = useCallback((swing: number) => {
    setPattern((p) => ({ ...p, swing: clampSwing(swing) }));
  }, []);

  const setSignature = useCallback((signature: SignatureId) => {
    setPattern((p) => ({ ...p, signature }));
  }, []);

  const setName = useCallback((name: string) => {
    setPattern((p) => ({ ...p, name: name.slice(0, 40) }));
  }, []);

  const tap = useCallback(() => {
    const taps = [...tapsRef.current, performance.now()].slice(-6);
    tapsRef.current = taps;
    const bpm = tapTempo(taps);
    if (bpm !== null) setBpm(bpm);
  }, [setBpm]);

  const randomize = useCallback(() => {
    setPattern((p) => ({ ...p, steps: generateRandom(p.signature) }));
  }, []);

  const clear = useCallback(() => {
    setPattern((p) => ({ ...p, steps: emptySteps() }));
  }, []);

  const setMaster = useCallback((patch: Partial<MasterParams>) => {
    const next = { ...stateRef.current.master, ...patch };
    stateRef.current.master = next;
    setMasterState(next);
    engineRef.current?.applyMaster(next);
    saveMaster(next);
  }, []);

  const setDrone = useCallback(
    (patch: Partial<DroneParams>) => {
      const next = { ...stateRef.current.drone, ...patch };
      stateRef.current.drone = next;
      setDroneState(next);
      // Only switching on may wake the audio; other changes follow an existing engine.
      if (next.on) engine().setDrone(next);
      else engineRef.current?.setDrone(next);
      saveDrone(next);
    },
    [engine],
  );

  const allPatterns = useMemo(() => [...FACTORY_PRESETS, ...userPatterns], [userPatterns]);

  const loadPattern = useCallback(
    (id: string) => {
      const found = allPatterns.find((p) => p.id === id);
      if (found) setPattern(clonePattern(found));
    },
    [allPatterns],
  );

  const persist = useCallback((next: Pattern[], message: string) => {
    setUserPatterns(next);
    if (saveUserPatterns(next)) toast.success(message);
    else toast.error("Couldn't save in this browser — storage is full or blocked.");
  }, []);

  /** Saves the current pattern. A factory preset is saved as a new pattern of your own. */
  const savePattern = useCallback(() => {
    const cur = stateRef.current.pattern;
    const name = cur.name.trim() || "Untitled";
    const exists = !cur.factory && userPatterns.some((p) => p.id === cur.id);
    const saved: Pattern = {
      ...clonePattern(cur),
      id: exists ? cur.id : newPatternId(),
      name,
      factory: false,
    };
    const next = exists
      ? userPatterns.map((p) => (p.id === saved.id ? saved : p))
      : [...userPatterns, saved];
    setPattern(clonePattern(saved));
    persist(next, `Saved "${name}"`);
  }, [userPatterns, persist]);

  const duplicatePattern = useCallback(() => {
    const cur = stateRef.current.pattern;
    const name = `${cur.name.trim() || "Untitled"} copy`.slice(0, 40);
    const copy: Pattern = { ...clonePattern(cur), id: newPatternId(), name, factory: false };
    setPattern(clonePattern(copy));
    persist([...userPatterns, copy], `Duplicated as "${name}"`);
  }, [userPatterns, persist]);

  const deletePattern = useCallback(() => {
    const cur = stateRef.current.pattern;
    if (cur.factory) return;
    setPattern(clonePattern(DEFAULT_PATTERN));
    persist(
      userPatterns.filter((p) => p.id !== cur.id),
      `Deleted "${cur.name}"`,
    );
  }, [userPatterns, persist]);

  const isSaved = pattern.factory || userPatterns.some((p) => p.id === pattern.id);

  return {
    pattern,
    master,
    drone,
    setDrone,
    userPatterns,
    samples,
    setSound,
    loadKit,
    addSamples,
    renameSample,
    removeSample,
    auditionSample,
    playing,
    currentStep,
    isSaved,
    togglePlay,
    preview,
    toggleStep,
    setTrack,
    setBpm,
    setSwing,
    setSignature,
    setName,
    tap,
    randomize,
    clear,
    setMaster,
    loadPattern,
    savePattern,
    duplicatePattern,
    deletePattern,
  };
}

export type DrumMachine = ReturnType<typeof useDrumMachine>;
