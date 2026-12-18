import { describe, expect, it } from "vitest";

import { DEFAULT_DRONE, droneFrequencies, toneCutoff } from "@/lib/drum/drone";
import {
  buildMidi,
  encodeWav,
  exportFileName,
  foldTail,
  loopSeconds,
  MIDI_PPQ,
} from "@/lib/drum/export";
import { DEFAULT_PATTERN, FACTORY_PRESETS } from "@/lib/drum/presets";
import { generateRandom } from "@/lib/drum/random";
import { isAcceptedSample, sampleLength, sampleNameFromFile } from "@/lib/drum/samples";
import {
  DEFAULT_SOUNDS,
  KITS,
  SOUNDS,
  defaultSounds,
  kitIdOf,
  sampleSoundId,
} from "@/lib/drum/sounds";
import { sanitizeDrone, sanitizePattern } from "@/lib/drum/storage";
import {
  audibleTracks,
  clampBpm,
  clampSwing,
  clonePattern,
  cycleStep,
  defaultTracks,
  emptySteps,
  stepDuration,
  swingFraction,
  tapTempo,
} from "@/lib/drum/timing";
import { SIGNATURES, SIGNATURE_IDS, TRACKS, type Pattern } from "@/lib/drum/types";
import { VOICES } from "@/lib/drum/voices";

function blank(overrides: Partial<Pattern> = {}): Pattern {
  return {
    id: "t",
    name: "Test",
    factory: false,
    signature: "4/4",
    bpm: 120,
    swing: 0,
    steps: emptySteps(),
    tracks: defaultTracks(),
    sounds: defaultSounds(),
    ...overrides,
  };
}

/** Note-on events as [tick, note, velocity]. */
function noteOns(bytes: Uint8Array): [number, number, number][] {
  const out: [number, number, number][] = [];
  let i = 22; // header (14) + track header (8)
  let tick = 0;
  while (i < bytes.length) {
    let delta = 0;
    for (;;) {
      const b = bytes[i++] ?? 0;
      delta = (delta << 7) | (b & 0x7f);
      if (!(b & 0x80)) break;
    }
    tick += delta;
    const status = bytes[i++] ?? 0;
    if (status === 0xff) {
      i++;
      const len = bytes[i++] ?? 0;
      i += len;
    } else {
      const note = bytes[i++] ?? 0;
      const vel = bytes[i++] ?? 0;
      if (status === 0x99) out.push([tick, note, vel]);
    }
  }
  return out;
}

describe("tempo and meter", () => {
  it("keeps BPM between 40 and 220", () => {
    expect(clampBpm(10)).toBe(40);
    expect(clampBpm(999)).toBe(220);
    expect(clampBpm(96)).toBe(96);
  });

  it("keeps swing between 0% and 75%", () => {
    expect(clampSwing(-5)).toBe(0);
    expect(clampSwing(90)).toBe(75);
  });

  it("gives each time signature its step count", () => {
    expect(SIGNATURE_IDS.map((id) => SIGNATURES[id].steps)).toEqual([16, 12, 12, 20]);
  });

  it("makes a step one sixteenth note long", () => {
    expect(stepDuration(120)).toBeCloseTo(0.125);
    expect(loopSeconds(blank({ bpm: 120 }), 4)).toBeCloseTo(8);
    expect(loopSeconds(blank({ bpm: 90, signature: "3/4" }), 2)).toBeCloseTo(4);
  });

  it("only delays off-beat steps when swinging", () => {
    expect(swingFraction(0, 60)).toBe(0);
    expect(swingFraction(1, 0)).toBe(0);
    expect(swingFraction(1, 50)).toBeCloseTo(1 / 3);
    expect(swingFraction(3, 75)).toBeCloseTo(0.5);
  });

  it("reads the tempo from taps", () => {
    expect(tapTempo([0])).toBeNull();
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
    // a long pause starts a new count
    expect(tapTempo([0, 500, 5000, 6000])).toBe(60);
  });
});

describe("steps and tracks", () => {
  it("cycles a step off, normal, accent, off", () => {
    expect(cycleStep(0)).toBe(1);
    expect(cycleStep(1)).toBe(2);
    expect(cycleStep(2)).toBe(0);
  });

  it("silences muted tracks and plays only soloed ones", () => {
    const tracks = defaultTracks();
    tracks[1]!.mute = true;
    expect(audibleTracks(tracks)).toEqual([true, false, true, true, true, true, true, true]);
    tracks[2]!.solo = true;
    tracks[1]!.solo = true;
    expect(audibleTracks(tracks)).toEqual([false, false, true, false, false, false, false, false]);
  });
});

describe("factory presets", () => {
  it("ships the five named presets with Bossa Nova Classic loaded first", () => {
    expect(FACTORY_PRESETS.map((p) => p.name)).toEqual([
      "Bossa Nova Classic",
      "Folk Waltz (3/4)",
      "808 Chill",
      "Bossa Shuffle",
      "Indie Folk",
    ]);
    expect(DEFAULT_PATTERN.name).toBe("Bossa Nova Classic");
    expect(FACTORY_PRESETS[1]?.signature).toBe("3/4");
  });

  it("keeps every preset inside its bar and starting on a kick", () => {
    for (const p of FACTORY_PRESETS) {
      const n = SIGNATURES[p.signature].steps;
      expect(p.steps[0]?.[0]).toBe(2);
      for (const row of p.steps) expect(row.slice(n).every((v) => v === 0)).toBe(true);
    }
  });
});

describe("random generator", () => {
  it("always builds a groove that fits the meter", () => {
    for (const sig of SIGNATURE_IDS) {
      const n = SIGNATURES[sig].steps;
      for (let i = 0; i < 40; i++) {
        const rows = generateRandom(sig);
        expect(rows).toHaveLength(TRACKS.length);
        expect(rows[0]?.[0]).toBe(2); // kick on the downbeat
        const hits = rows.flat().filter((v) => v > 0).length;
        expect(hits).toBeGreaterThanOrEqual(4);
        expect(hits).toBeLessThan(n * 4);
        for (const row of rows) expect(row.slice(n).every((v) => v === 0)).toBe(true);
        // something keeps time besides the kick
        expect(rows.slice(1).some((r) => r.some((v) => v > 0))).toBe(true);
      }
    }
  });
});

describe("MIDI export", () => {
  it("uses the General MIDI drum notes", () => {
    const notes = Object.fromEntries(TRACKS.map((t) => [t.id, t.midi]));
    expect(notes).toMatchObject({ kick: 36, snare: 38, rim: 37, chh: 42, ohh: 46 });
  });

  it("writes notes at the right ticks with louder accents", () => {
    const p = blank();
    p.steps[0]![0] = 2;
    p.steps[1]![4] = 1;
    p.steps[3]![1] = 1;
    const bytes = buildMidi(p, 2);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("MThd");
    expect((bytes[12]! << 8) | bytes[13]!).toBe(MIDI_PPQ);
    const ons = noteOns(bytes);
    expect(ons).toHaveLength(6);
    expect(ons[0]).toEqual([0, 36, 122]);
    expect(ons[1]).toEqual([120, 42, 88]);
    expect(ons[2]).toEqual([480, 38, 88]);
    expect(ons[3]?.[0]).toBe(1920); // bar two starts four beats later
  });

  it("swings off-beats and leaves muted tracks out", () => {
    const p = blank({ swing: 75 });
    p.steps[3]![1] = 1;
    p.steps[0]![0] = 1;
    p.tracks[0]!.mute = true;
    expect(noteOns(buildMidi(p, 1))).toEqual([[180, 42, 88]]);
  });
});

describe("WAV export", () => {
  it("folds the tail back so the loop is exactly as long as the bars", () => {
    const folded = foldTail(new Float32Array([1, 2, 3, 4, 5]), 4);
    expect(Array.from(folded)).toEqual([6, 2, 3, 4]);
  });

  it("writes a 16-bit stereo WAV header", () => {
    const buf = encodeWav([new Float32Array(100), new Float32Array(100)], 44100);
    const v = new DataView(buf);
    expect(buf.byteLength).toBe(44 + 100 * 4);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint16(34, true)).toBe(16);
  });

  it("names files after the pattern, tempo and length", () => {
    expect(
      exportFileName(blank({ name: "Folk Waltz (3/4)", bpm: 96, signature: "3/4" }), 4, "wav"),
    ).toBe("folk-waltz-3-4_96bpm_3-4_4bars.wav");
  });
});

describe("saved patterns", () => {
  it("survives a save and load round trip", () => {
    const p = clonePattern(DEFAULT_PATTERN);
    const back = sanitizePattern(JSON.parse(JSON.stringify({ ...p, factory: false })));
    expect(back).toEqual({ ...p, factory: false });
  });

  it("rejects junk and repairs out-of-range values", () => {
    expect(sanitizePattern({ id: "x" })).toBeNull();
    const fixed = sanitizePattern({ id: "x", name: "N", signature: "5/4", bpm: 900, swing: -3 });
    expect(fixed?.bpm).toBe(220);
    expect(fixed?.swing).toBe(0);
    expect(fixed?.steps).toHaveLength(8);
  });
});

describe("analog drone", () => {
  it("tunes the root from C to B in octave 2 or 3", () => {
    const a2 = { ...DEFAULT_DRONE, root: 9, octave: 2 as const };
    expect(droneFrequencies(a2)[0]).toBeCloseTo(110, 3);
    expect(droneFrequencies({ ...a2, octave: 3 })[0]).toBeCloseTo(220, 3);
    expect(droneFrequencies({ ...a2, root: 0 })[0]).toBeCloseTo(65.41, 2);
  });

  it("places the harmony voice at the chosen interval above the root", () => {
    const a2 = { ...DEFAULT_DRONE, root: 9, octave: 2 as const };
    const ratio = (interval: typeof a2.interval) => {
      const [root, harmony] = droneFrequencies({ ...a2, interval });
      return harmony / root;
    };
    expect(ratio("octave")).toBeCloseTo(2, 5);
    expect(ratio("fifth")).toBeCloseTo(2 ** (7 / 12), 5);
    expect(ratio("fourth")).toBeCloseTo(2 ** (5 / 12), 5);
    expect(ratio("maj3")).toBeCloseTo(2 ** (4 / 12), 5);
    expect(ratio("min3")).toBeCloseTo(2 ** (3 / 12), 5);
    expect(ratio("maj7")).toBeCloseTo(2 ** (11 / 12), 5);
    expect(ratio("min7")).toBeCloseTo(2 ** (10 / 12), 5);
  });

  it("opens the filter from dark to bright", () => {
    expect(toneCutoff(0)).toBeCloseTo(140);
    expect(toneCutoff(1)).toBeCloseTo(5200);
    expect(toneCutoff(0.5)).toBeGreaterThan(toneCutoff(0.2));
  });
});

describe("drone sound mode", () => {
  it("starts warm and remembers cello", () => {
    expect(DEFAULT_DRONE.mode).toBe("warm");
    expect(sanitizeDrone({ mode: "cello" }).mode).toBe("cello");
    expect(sanitizeDrone({ mode: "banjo" }).mode).toBe("warm");
    expect(sanitizeDrone({ interval: "maj7" }).interval).toBe("maj7");
  });
});

describe("sound library", () => {
  it("has at least 20 built-in sounds, each with a synthesized voice", () => {
    expect(SOUNDS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(SOUNDS.map((s) => s.id)).size).toBe(SOUNDS.length);
    for (const s of SOUNDS) expect(typeof VOICES[s.id]).toBe("function");
  });

  it("includes the named kicks, snares, percussion and hats", () => {
    const names = SOUNDS.map((s) => s.name);
    for (const n of [
      "808 Deep",
      "CR-78 Soft",
      "Folk Thump",
      "Lo-Fi Punch",
      "808 Crisp",
      "Brush Snare",
      "Tight Rim Snare",
      "Vintage Clap",
      "Claves",
      "Woodblock",
      "Rimshot",
      "Cabasa",
      "Shaker",
      "Maracas",
      "Tambourine",
      "Cowbell",
      "Low Conga",
      "High Conga",
      "Bongo",
      "Guiro",
      "Closed HH",
      "Open HH",
      "Pedal HH",
      "Brush Ride",
    ]) {
      expect(names).toContain(n);
    }
  });

  it("offers four kits that each load a sound on all 8 tracks", () => {
    expect(KITS.map((k) => k.name)).toEqual([
      "Bossa CR-78",
      "Classic 808",
      "Acoustic Folk",
      "Lo-Fi Tape",
    ]);
    const ids = new Set(SOUNDS.map((s) => s.id));
    for (const k of KITS) {
      expect(k.sounds).toHaveLength(TRACKS.length);
      for (const s of k.sounds) expect(ids.has(s)).toBe(true);
      expect(kitIdOf(k.sounds)).toBe(k.id);
    }
    expect(kitIdOf(DEFAULT_PATTERN.sounds)).toBe("bossa-cr78");
    expect(kitIdOf(["clap", ...DEFAULT_SOUNDS.slice(1)])).toBeNull();
  });

  it("writes the swapped sound's own note to MIDI, and the track's note for a sample", () => {
    const p = blank();
    p.steps[0]![0] = 1;
    p.steps[1]![0] = 1;
    p.sounds[0] = "clap";
    p.sounds[1] = sampleSoundId("abc");
    expect(
      noteOns(buildMidi(p, 1))
        .map((e) => e[1])
        .sort(),
    ).toEqual([38, 39]);
  });

  it("keeps a track's sound through save and load, and repairs unknown ones", () => {
    const p = blank();
    p.sounds[2] = "cowbell";
    p.sounds[3] = sampleSoundId("abc");
    const back = sanitizePattern(JSON.parse(JSON.stringify(p)));
    expect(back?.sounds).toEqual(p.sounds);
    const old = sanitizePattern({ id: "x", name: "N", signature: "4/4", sounds: ["nope"] });
    expect(old?.sounds).toEqual(DEFAULT_SOUNDS);
  });
});

describe("custom samples", () => {
  it("accepts only wav, mp3 and ogg files", () => {
    expect(isAcceptedSample({ name: "Snare 01.WAV", type: "" })).toBe(true);
    expect(isAcceptedSample({ name: "clap.mp3", type: "audio/mpeg" })).toBe(true);
    expect(isAcceptedSample({ name: "hat.ogg", type: "audio/ogg" })).toBe(true);
    expect(isAcceptedSample({ name: "notes.txt", type: "text/plain" })).toBe(false);
    expect(isAcceptedSample({ name: "photo.png", type: "image/png" })).toBe(false);
  });

  it("names a sample after its file", () => {
    expect(sampleNameFromFile("My Snare 01.wav")).toBe("My Snare 01");
    expect(sampleNameFromFile(".wav")).toBe("Sample");
  });

  it("plays the whole sample at the default decay and fades it early below that", () => {
    expect(sampleLength(1, 1, 0.5)).toBe(1);
    expect(sampleLength(1, 1, 1)).toBe(1);
    expect(sampleLength(1, 1, 0.25)).toBeCloseTo(0.25);
    expect(sampleLength(1, 1, 0)).toBeCloseTo(0.02);
  });

  it("plays a sample shorter when it is tuned up", () => {
    expect(sampleLength(1, 2, 0.5)).toBeCloseTo(0.5);
    expect(sampleLength(1, 0.5, 0.5)).toBeCloseTo(2);
  });
});
