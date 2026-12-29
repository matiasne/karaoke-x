// Score mode: each judge gives the singer a score, shown on a scale that runs
// from red at the bottom, through yellow, to green at the top.

import type { CSSProperties } from "react";

// Scores go from 0 to this. The bars in globals.css read a score as a percentage, so it stays 100.
export const MAX_SCORE = 100;

// A whole number inside the range, whatever comes in.
export function clampScore(value: number) {
  return Math.round(Math.min(Math.max(value || 0, 0), MAX_SCORE));
}

// Where a score sits on the scale. Keep in sync with --score-scale in globals.css.
export function scoreColor(score: number) {
  return `hsl(${score * 1.3 - 5} 100% 55%)`;
}

// Inline style that hands a score and its color to the stylesheet, as --score and --score-color.
// Without a score neither is set, and the styles fall back to their unlit look.
export function scoreStyle(score: number | null) {
  if (score === null) return undefined;
  return { "--score": score, "--score-color": scoreColor(score) } as CSSProperties;
}
