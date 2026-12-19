import { useEffect } from 'react';
import { rewriteDeploymentSentence } from './rewrite-copy';
import { COMMIT_BANNER_MS, useUiStore } from './store';

export function CommitBanner(): React.ReactElement | null {
  const banner = useUiStore((state) => state.commitBanner);
  const clearCommitBanner = useUiStore((state) => state.clearCommitBanner);

  useEffect(() => {
    if (banner === null) return;
    const elapsed = performance.now() - banner.committedAt;
    const remaining = Math.max(0, COMMIT_BANNER_MS - elapsed);
    const timer = setTimeout(clearCommitBanner, remaining);
    return () => clearTimeout(timer);
  }, [banner, clearCommitBanner]);

  if (banner === null) return null;
  if (
    banner.phrases !== undefined &&
    banner.rewriteNumber !== undefined &&
    banner.secondsAfterMove !== undefined
  ) {
    return (
      <div className="commit-banner commit-banner-rewrite" role="status">
        <div className="commit-banner-detail commit-banner-rewrite-text">
          {rewriteDeploymentSentence({
            number: banner.rewriteNumber,
            secondsAfterMove: banner.secondsAfterMove,
            triggerKind: banner.triggerKind,
            crossingName: banner.crossingName,
            phrases: banner.phrases,
          })}
        </div>
      </div>
    );
  }
  const diagnosis =
    banner.diagnosis !== null && banner.diagnosis.length > 0
      ? banner.diagnosis
      : banner.origin === 'mutation'
        ? 'Policy mutation'
        : '—';
  const detail =
    banner.changes === null || banner.changes.length === 0
      ? diagnosis
      : `${diagnosis} · ${banner.changes}`;

  return (
    <div className="commit-banner" role="status">
      <div className="commit-banner-row">
        <span className="commit-banner-title">New controller live</span>
        <span className="tag commit-origin">{banner.origin}</span>
        <span className="tag commit-provider">{banner.providerLabel}</span>
      </div>
      <div className="commit-banner-detail" title={detail}>
        {detail}
      </div>
    </div>
  );
}
