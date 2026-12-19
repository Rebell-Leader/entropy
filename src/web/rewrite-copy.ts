export type RewriteTriggerKind = 'player' | 'reopening' | 'scheduled' | 'search_now';

export interface SearchTrigger {
  kind: RewriteTriggerKind;
  at: number;
  crossingId?: string;
}

export interface RewriteCopyEntry {
  number: number;
  secondsAfterMove: number;
  triggerKind?: RewriteTriggerKind;
  crossingName?: string;
  phrases: string[];
}

export function rewriteDeploymentSentence(entry: RewriteCopyEntry): string {
  const seconds = entry.secondsAfterMove.toFixed(1);
  const phrases = entry.phrases.join(' · ');
  switch (entry.triggerKind ?? 'player') {
    case 'reopening':
      return `Rewrite ${entry.number} deployed ${seconds} s after the ${entry.crossingName ?? 'crossing'} reopened: ${phrases}`;
    case 'search_now':
      return `Rewrite ${entry.number} deployed ${seconds} s after Search now: ${phrases}`;
    case 'scheduled':
      return `Rewrite ${entry.number} deployed ${seconds} s after the scheduled world change: ${phrases}`;
    default:
      return `Rewrite ${entry.number} deployed ${seconds} s after your move: ${phrases}`;
  }
}
