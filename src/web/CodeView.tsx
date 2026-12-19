import {
  candidateDisplayStatus,
  candidateModelLabel,
  candidateSource,
} from './candidate-utils';
import { useUiStore } from './store';

export interface CodeViewProps {
  open: boolean;
  onToggle: () => void;
}

export function CodeView({ open, onToggle }: CodeViewProps): React.ReactElement {
  const candidates = useUiStore((state) => state.candidates);
  const selectedCandidateId = useUiStore((state) => state.selectedCandidateId);
  const liveCandidateId = useUiStore((state) => state.liveCandidate?.id ?? null);
  const candidateChanges = useUiStore((state) => state.candidateChanges);
  if (!open) {
    return (
      <aside className="code-view code-view-collapsed">
        <button type="button" className="code-toggle" onClick={onToggle} title="Show code">
          ‹ code
        </button>
      </aside>
    );
  }
  const selected =
    selectedCandidateId === null
      ? null
      : candidates.find((candidate) => candidate.id === selectedCandidateId) ?? null;
  const parent =
    selected === null || selected.parentId === null
      ? null
      : candidates.find((candidate) => candidate.id === selected.parentId) ?? null;
  const parentSource =
    parent === null
      ? '(no parent candidate source)'
      : candidateSource(parent);

  return (
    <aside className="code-view">
      <div className="code-view-header">
        <button type="button" className="code-toggle" onClick={onToggle} title="Collapse code">
          ›
        </button>
        {selected === null ? (
          <span>Select a candidate to inspect its controller source.</span>
        ) : (
          <>
            <strong>{selected.id}</strong>
            <span>{selected.origin}</span>
            <span>{candidateModelLabel(selected)}</span>
            <span>{candidateDisplayStatus(selected, liveCandidateId)}</span>
          </>
        )}
      </div>
      {selected !== null && candidateChanges[selected.id] !== undefined ? (
        <div className="code-changes">{candidateChanges[selected.id]!.join(' · ')}</div>
      ) : null}
      {selected !== null && selected.diagnosis !== null ? (
        <div className="code-diagnosis">
          <span className="tag">model's note</span> {selected.diagnosis}
        </div>
      ) : null}
      {selected !== null ? (
        <div className="code-columns">
          <div className="code-column">
            <div className="code-label">
              candidate source {selected.controller.kind === 'policy' ? '(policy JSON)' : ''}
            </div>
            <pre>{candidateSource(selected)}</pre>
          </div>
          <div className="code-column">
            <div className="code-label">
              parent source {parent?.controller.kind === 'policy' ? '(policy JSON)' : ''}
            </div>
            <pre>{parentSource}</pre>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
