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
 * Chaos-round resilience: min(1, sum(actual) / sum(reference)) over the
 * round, as a percentage with one decimal. Zero-reference windows are
 * skipped and counted. The worst stretch is the minimum of the same ratio
 * over every sliding 600-tick (six-window) stretch; stretches with a zero
 * reference sum are skipped.
 */
export function resilience(
  actualByWindow: number[],
  referenceByWindow: number[],
): ResilienceResult {
  let scoredWindows = 0;
  let skippedWindows = 0;
  let actualTotal = 0;
  let referenceTotal = 0;

  for (let i = 0; i < referenceByWindow.length; i++) {
    const reference = referenceByWindow[i]!;
    if (!(reference > 0)) {
      skippedWindows += 1;
      continue;
    }
    scoredWindows += 1;
    referenceTotal += reference;
    actualTotal += actualByWindow[i] ?? 0;
  }

  const headlineRatio =
    referenceTotal > 0
      ? Math.min(1, Math.max(0, actualTotal / referenceTotal))
      : 0;

  let worst: number | null = null;
  for (
    let start = 0;
    start + STRETCH_WINDOWS <= referenceByWindow.length;
    start++
  ) {
    let stretchActual = 0;
    let stretchReference = 0;
    for (let i = start; i < start + STRETCH_WINDOWS; i++) {
      stretchReference += referenceByWindow[i]!;
      stretchActual += actualByWindow[i] ?? 0;
    }
    if (!(stretchReference > 0)) continue;
    const ratio = Math.min(1, Math.max(0, stretchActual / stretchReference));
    if (worst === null || ratio < worst) worst = ratio;
  }

  return {
    percent: roundOneDecimal(headlineRatio * 100),
    worstStretchPercent: roundOneDecimal((worst ?? 0) * 100),
    scoredWindows,
    skippedWindows,
  };
}
