import type { Candidate, Controller } from '../contracts';

export function candidateModelLabel(candidate: Candidate): string {
  if (candidate.call !== null) return candidate.call.model;
  if (candidate.origin === 'heuristic') return 'congestion.js';
  if (candidate.origin === 'mutation') return 'policy mutation';
  return '—';
}

export function candidateForecastLabel(
  candidate: Candidate,
  incumbentExports: number | null,
): string {
  if (candidate.rollout === null) return '—';
  const exports = candidate.rollout.exports;
  if (incumbentExports === null) return String(exports);
  const delta = exports - incumbentExports;
  return `${exports} (${delta >= 0 ? '+' : ''}${delta} vs ${incumbentExports})`;
}

export function candidateReasonLabel(candidate: Candidate): string {
  if (candidate.invalidReason !== null) return candidate.invalidReason;
  if (candidate.status === 'stale') return 'duplicate source or stale revision';
  if (candidate.status === 'tie') return 'ties current forecast';
  if (candidate.status === 'worse') return 'below best candidate';
  return '';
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
