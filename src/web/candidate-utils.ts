import type { Candidate, Controller } from '../contracts';

export function candidateModelLabel(candidate: Candidate): string {
  if (candidate.call !== null) return candidate.call.model;
  if (candidate.origin === 'heuristic') return 'congestion.js';
  if (candidate.origin === 'mutation') return 'policy mutation';
  return '—';
}

export function exportsForecastLabel(
  exports: number,
  incumbentExports: number | null,
): string {
  if (incumbentExports === null) return String(exports);
  const delta = exports - incumbentExports;
  return `${exports} (${delta >= 0 ? '+' : ''}${delta} vs ${incumbentExports})`;
}

export function candidateForecastLabel(
  candidate: Candidate,
  incumbentExports: number | null,
): string {
  if (candidate.rollout === null) return '—';
  return exportsForecastLabel(candidate.rollout.exports, incumbentExports);
}

export function candidateCardForecastLabel(
  candidate: Candidate,
  candidateForecasts: Record<string, number>,
  incumbentExports: number | null,
): string {
  const own = Object.prototype.hasOwnProperty.call(candidateForecasts, candidate.id)
    ? candidateForecasts[candidate.id]!
    : candidate.rollout?.exports ?? null;
  if (own === null) return '—';
  return exportsForecastLabel(own, incumbentExports);
}

export type CandidateDisplayStatus = Candidate['status'] | 'replaced';

export function candidateDisplayStatus(
  candidate: Candidate,
  liveCandidateId: string | null,
): CandidateDisplayStatus {
  if (candidate.status === 'winner' && candidate.id !== liveCandidateId) return 'replaced';
  return candidate.status;
}

export function candidateStatusClass(status: CandidateDisplayStatus): string {
  if (status === 'winner') return 'status-winner';
  if (status === 'replaced') return 'status-replaced';
  if (status === 'invalid' || status === 'stale') return 'status-invalid';
  if (status === 'tie') return 'status-tie';
  return '';
}

export function candidateReasonLabel(candidate: Candidate): string {
  if (candidate.invalidReason !== null) return candidate.invalidReason;
  if (candidate.status === 'stale') return 'duplicate source or stale revision';
  if (candidate.status === 'tie') return 'ties current forecast';
  if (candidate.status === 'worse') return 'below best candidate';
  return '';
}

export function sortCandidatesForTray(candidates: Candidate[]): Candidate[] {
  const rank = (candidate: Candidate): number => {
    if (candidate.rollout !== null) return 0;
    if (candidate.status === 'pending') return 1;
    return 2;
  };
  return candidates.slice().sort((a, b) => {
    const rankA = rank(a);
    const rankB = rank(b);
    if (rankA !== rankB) return rankA - rankB;
    if (a.rollout !== null && b.rollout !== null) {
      return b.rollout.exports - a.rollout.exports;
    }
    return 0;
  });
}

export function candidateTimingLabel(
  candidate: Candidate,
  secondsSinceCommand: number | null,
): string {
  const generation =
    candidate.generation > 0 ? `gen ${candidate.generation}` : candidate.origin;
  if (secondsSinceCommand === null) return generation;
  return `${generation} · +${Math.max(0, secondsSinceCommand).toFixed(1)}s`;
}

export function sparklinePoints(
  values: number[],
  width: number,
  height: number,
  maxValue: number,
): string {
  if (values.length === 0) return '';
  const max = Math.max(1, maxValue);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const points: string[] = [];
  for (let i = 0; i < values.length; i++) {
    const value = Math.max(0, values[i]!);
    const x = i * step;
    const y = height - (value / max) * height;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

export function controllerSource(controller: Controller): string {
  if (controller.kind === 'code') return controller.code;
  return JSON.stringify(controller.policy, null, 2);
}

export function candidateSource(candidate: Candidate): string {
  const source = controllerSource(candidate.controller);
  if (candidate.controller.kind !== 'code') return source;
  if (source.includes('// DIAGNOSIS:')) return source;
  return [
    `// DIAGNOSIS: ${candidate.diagnosis ?? ''}`,
    `// EXPECT: ${candidate.expect ?? ''}`,
    source,
  ].join('\n');
}
