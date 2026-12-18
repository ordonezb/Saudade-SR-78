import { useState } from "react";

import { lockLandscape } from "@/lib/orientation";

/**
 * Covers the machine on a phone held upright (see .rotate-overlay in styles.css,
 * which shows it only on narrow portrait screens).
 */
export function RotateOverlay() {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <div className="rotate-overlay" role="dialog" aria-modal="true" aria-labelledby="rotate-title">
      <div className="rotate-card">
        <div className="brand-stripes" aria-hidden="true">
          <span style={{ background: "var(--cap-red)" }} />
          <span style={{ background: "var(--cap-orange)" }} />
          <span style={{ background: "var(--cap-yellow)" }} />
          <span style={{ background: "var(--cap-cream)" }} />
        </div>
        <div className="rotate-phone" aria-hidden="true">
          <span className="lamp" data-color="amber" data-on="true" />
        </div>
        <h2 id="rotate-title" className="brand text-base">
          Rotate your device to landscape
        </h2>
        <p className="text-sm leading-snug text-ink-dim">
          The front panel is wide, like the real thing. Turn your phone sideways to play.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            className="hw-btn"
            data-tone="orange"
            onClick={() => void lockLandscape(true)}
          >
            Turn it for me
          </button>
          <button
            type="button"
            className="hw-btn"
            data-tone="dark"
            onClick={() => setDismissed(true)}
          >
            Stay upright
          </button>
        </div>
      </div>
    </div>
  );
}
