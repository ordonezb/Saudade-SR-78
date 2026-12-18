import { useRef, type KeyboardEvent, type PointerEvent } from "react";

interface KnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Value restored on double-click. */
  defaultValue: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  size?: "sm" | "md";
  tone?: "cream" | "orange";
  /** Show the label and value under the dial. */
  showLabel?: boolean;
}

/** A rotary knob: drag up or down, use the arrow keys, or double-click to reset. */
export function Knob({
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  onChange,
  format = (v) => String(v),
  size = "md",
  tone = "cream",
  showLabel = false,
}: KnobProps) {
  const drag = useRef<{ y: number; value: number } | null>(null);
  const range = max - min;
  const angle = -135 + ((value - min) / range) * 270;

  const commit = (raw: number) => {
    const snapped = Math.round((raw - min) / step) * step + min;
    const next = Math.min(max, Math.max(min, Number(snapped.toFixed(4))));
    if (next !== value) onChange(next);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, value };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const delta = (drag.current.y - e.clientY) / (e.shiftKey ? 600 : 150);
    commit(drag.current.value + delta * range);
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const big = Math.max(step, range / 10);
    let next: number | null = null;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") next = value + step;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = value - step;
    else if (e.key === "PageUp") next = value + big;
    else if (e.key === "PageDown") next = value - big;
    else if (e.key === "Home") next = min;
    else if (e.key === "End") next = max;
    if (next === null) return;
    e.preventDefault();
    commit(next);
  };

  return (
    <div
      className="knob"
      data-size={size}
      data-tone={tone}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={format(value)}
      title={`${label}: ${format(value)}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => onChange(defaultValue)}
      onKeyDown={onKeyDown}
    >
      <div className="knob-dial">
        <div className="knob-pointer" style={{ transform: `rotate(${angle}deg)` }} />
      </div>
      {showLabel && (
        <>
          <span className="knob-value">{format(value)}</span>
          <span className="silk">{label}</span>
        </>
      )}
    </div>
  );
}
