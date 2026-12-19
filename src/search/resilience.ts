const STRETCH_WINDOWS = 6;

export interface ResilienceResult {
  percent: number;
  worstStretchPercent: number;
  scoredWindows: number;
  skippedWindows: number;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Chaos-round resilience: mean of min(1, actual / reference) over 100-tick
 * windows with a positive reference, as a percentage with one decimal.
 * Zero-reference windows are skipped and counted. The worst stretch is the
 * minimum average score over any 600-tick (six-window) stretch of scored
 * windows; short inputs use all available windows.
 */
export function resilience(
  actualByWindow: number[],
  referenceByWindow: number[],
): ResilienceResult {
  const scores: (number | null)[] = [];
  let scoredWindows = 0;
  let skippedWindows = 0;
  let total = 0;

  for (let i = 0; i < referenceByWindow.length; i++) {
    const reference = referenceByWindow[i]!;
    if (!(reference > 0)) {
      scores.push(null);
      skippedWindows += 1;
      continue;
    }
    const actual = actualByWindow[i] ?? 0;
    const score = Math.min(1, Math.max(0, actual / reference));
    scores.push(score);
    scoredWindows += 1;
    total += score;
  }

  const percent = scoredWindows > 0 ? (total / scoredWindows) * 100 : 0;
  const stretchLength = Math.min(STRETCH_WINDOWS, scores.length);
  let worst: number | null = null;
  if (stretchLength > 0) {
    for (let start = 0; start + stretchLength <= scores.length; start++) {
      let sum = 0;
      let count = 0;
      for (let i = start; i < start + stretchLength; i++) {
        const score = scores[i];
        if (score !== null && score !== undefined) {
          sum += score;
          count += 1;
        }
      }
      if (count === 0) continue;
      const average = sum / count;
      if (worst === null || average < worst) worst = average;
    }
  }

  return {
    percent: roundOneDecimal(percent),
    worstStretchPercent: roundOneDecimal((worst ?? 0) * 100),
    scoredWindows,
    skippedWindows,
  };
}
