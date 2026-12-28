import { useId } from "react";

// A glossy talent-show "X". Off = chrome white, on = glowing red, dim = unlit.
// The glow itself comes from CSS (drop-shadow) so it can be animated.

const X_PATH = "M10 22 22 10 50 38 78 10 90 22 62 50 90 78 78 90 50 62 22 90 10 78 38 50Z";

export type BigXState = "off" | "on" | "dim";

const FILLS: Record<BigXState, [string, string, string]> = {
  off: ["#ffffff", "#e4e6ee", "#9a9eb0"],
  on: ["#ff7a7a", "#ff1a2e", "#8c0013"],
  dim: ["#5a5866", "#3a3844", "#24222c"],
};

export function BigX({ state = "off", className = "" }: { state?: BigXState; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [top, mid, bottom] = FILLS[state];

  return (
    <svg className={`big-x big-x-${state} ${className}`} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="0.5" stopColor={mid} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
        <linearGradient id={`${id}-gloss`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <path d={X_PATH} />
        </clipPath>
      </defs>

      <path d={X_PATH} fill={`url(#${id}-fill)`} stroke="rgba(0,0,0,0.55)" strokeWidth="2" strokeLinejoin="round" />
      {/* Glass highlight across the upper half */}
      <g clipPath={`url(#${id}-clip)`}>
        <ellipse cx="50" cy="18" rx="62" ry="34" fill={`url(#${id}-gloss)`} opacity={state === "dim" ? 0.25 : 0.9} />
      </g>
      <path d={X_PATH} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="0.8" strokeLinejoin="round" />
    </svg>
  );
}
