import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BAR_CHOICES,
  buildMidi,
  downloadBlob,
  exportFileName,
  loopSeconds,
  renderWav,
} from "@/lib/drum/export";
import type { DroneParams } from "@/lib/drum/drone";
import type { MasterParams, Pattern } from "@/lib/drum/types";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pattern: Pattern;
  master: MasterParams;
  drone: DroneParams;
}

type WavState =
  | { status: "rendering" }
  | { status: "ready"; blob: Blob; bars: number; drone: boolean }
  | { status: "error" };

export function ExportDialog({ open, onOpenChange, pattern, master, drone }: Props) {
  const [bars, setBars] = useState<number>(2);
  const [withDrone, setWithDrone] = useState(false);
  // Start from the panel: include the drone if it is switched on.
  useEffect(() => {
    if (open) setWithDrone(drone.on);
  }, [open, drone.on]);
  const [wav, setWav] = useState<WavState>({ status: "rendering" });

  // The WAV is rendered as soon as the panel opens, so the download starts on one click.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setWav({ status: "rendering" });
    renderWav(pattern, master, bars, withDrone ? drone : null)
      .then((blob) => {
        if (!cancelled) setWav({ status: "ready", blob, bars, drone: withDrone });
      })
      .catch((err: unknown) => {
        console.error(err);
        if (!cancelled) setWav({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [open, bars, pattern, master, withDrone, drone]);

  const seconds = loopSeconds(pattern, bars);

  const downloadWav = () => {
    if (wav.status !== "ready") return;
    const base = exportFileName(pattern, wav.bars, "wav");
    const name = wav.drone ? base.replace(/\.wav$/, "_drone.wav") : base;
    downloadBlob(wav.blob, name);
    toast.success(`Downloaded ${name}`);
  };

  const downloadMidi = () => {
    const name = exportFileName(pattern, bars, "mid");
    downloadBlob(new Blob([buildMidi(pattern, bars)], { type: "audio/midi" }), name);
    toast.success(`Downloaded ${name}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto border-2 border-border bg-card font-label sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="brand text-base">Export for GarageBand</DialogTitle>
          <DialogDescription className="text-ink-dim">
            "{pattern.name}" · {pattern.bpm} BPM · {pattern.signature}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <span className="silk" id="bars-label">
            Loop length
          </span>
          <div className="flex gap-2" role="radiogroup" aria-labelledby="bars-label">
            {BAR_CHOICES.map((b) => (
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={bars === b}
                className="hw-btn flex-1"
                data-tone={bars === b ? "orange" : "dark"}
                data-down={bars === b}
                onClick={() => setBars(b)}
              >
                {b} {b === 1 ? "bar" : "bars"}
              </button>
            ))}
          </div>
          <p className="font-display text-xs text-led-amber" data-testid="loop-length">
            {seconds.toFixed(2)} s
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="module flex flex-col gap-2">
            <span className="silk module-title">Audio loop</span>
            <p className="text-sm leading-snug text-ink-dim">
              Stereo WAV with your sound, warmth and reverb, cut to loop seamlessly.
            </p>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={withDrone}
                onChange={(e) => setWithDrone(e.target.checked)}
              />
              Include Drone in WAV Export
            </label>
            <button
              type="button"
              className="hw-btn mt-auto"
              data-tone="orange"
              disabled={wav.status !== "ready"}
              onClick={downloadWav}
            >
              {wav.status === "rendering"
                ? "Rendering…"
                : wav.status === "error"
                  ? "Render failed"
                  : "Download WAV"}
            </button>
          </div>
          <div className="module flex flex-col gap-2">
            <span className="silk module-title">MIDI notes</span>
            <p className="text-sm leading-snug text-ink-dim">
              Standard drum notes to play one of GarageBand's own kits.
            </p>
            <button type="button" className="hw-btn mt-auto" onClick={downloadMidi}>
              Download MIDI
            </button>
          </div>
        </div>

        <p className="text-sm leading-snug text-ink-dim">
          Set the GarageBand project to {pattern.bpm} BPM and {pattern.signature}, then drag the
          file onto a track. Muted tracks are left out.
        </p>
      </DialogContent>
    </Dialog>
  );
}
