import { useEffect, useRef, useState, type DragEvent } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SAMPLE_ACCEPT, SAMPLE_NAME_MAX, type SampleInfo } from "@/lib/drum/samples";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  samples: SampleInfo[];
  onAdd: (files: File[]) => Promise<void>;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onPreview: (id: string) => void;
}

function SampleRow({
  sample,
  onRename,
  onDelete,
  onPreview,
}: {
  sample: SampleInfo;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onPreview: (id: string) => void;
}) {
  const [name, setName] = useState(sample.name);
  useEffect(() => setName(sample.name), [sample.name]);

  const commit = () => {
    const clean = name.trim();
    if (clean && clean !== sample.name) onRename(sample.id, clean);
    else setName(sample.name);
  };

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2">
      <button
        type="button"
        className="hw-btn"
        data-size="xs"
        data-tone="yellow"
        aria-label={`Play ${sample.name}`}
        onClick={() => onPreview(sample.id)}
      >
        ▶
      </button>
      <input
        className="hw-field"
        aria-label={`Name of ${sample.name}`}
        maxLength={SAMPLE_NAME_MAX}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <span className="font-display text-xs text-ink-dim">{sample.duration.toFixed(2)} s</span>
      <button
        type="button"
        className="hw-btn"
        data-size="xs"
        data-tone="red"
        aria-label={`Delete ${sample.name}`}
        onClick={() => onDelete(sample.id)}
      >
        &nbsp;Delete&nbsp;
      </button>
    </li>
  );
}

export function SamplePool({
  open,
  onOpenChange,
  samples,
  onAdd,
  onRename,
  onDelete,
  onPreview,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const add = async (list: FileList | null) => {
    const files = list ? Array.from(list) : [];
    if (files.length === 0) return;
    setBusy(true);
    try {
      await onAdd(files);
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    void add(e.dataTransfer.files);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto border-2 border-border bg-card font-label sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="brand text-base">Sample Pool</DialogTitle>
          <DialogDescription className="text-ink-dim">
            Your own one-shot sounds. Each one appears under "Custom Samples" in the sound menu of
            every track.
          </DialogDescription>
        </DialogHeader>

        <div
          className="drop-zone"
          data-over={over}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <p className="text-sm text-ink">Drop WAV, MP3 or OGG files here</p>
          <button
            type="button"
            className="hw-btn"
            data-tone="orange"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? "Adding…" : "Choose files"}
          </button>
          <input
            ref={input}
            type="file"
            className="sr-only"
            aria-label="Upload samples"
            accept={SAMPLE_ACCEPT}
            multiple
            tabIndex={-1}
            onChange={(e) => {
              void add(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {samples.length === 0 ? (
          <p className="text-sm leading-snug text-ink-dim">
            No samples yet. Files stay in this browser on this device and are never uploaded
            anywhere.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Samples">
            {samples.map((s) => (
              <SampleRow
                key={s.id}
                sample={s}
                onRename={onRename}
                onDelete={onDelete}
                onPreview={onPreview}
              />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
