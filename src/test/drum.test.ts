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
import { sanitizePattern } from "@/lib/drum/storage";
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
  });

  it("opens the filter from dark to bright", () => {
    expect(toneCutoff(0)).toBeCloseTo(140);
    expect(toneCutoff(1)).toBeCloseTo(5200);
    expect(toneCutoff(0.5)).toBeGreaterThan(toneCutoff(0.2));
  });
});
