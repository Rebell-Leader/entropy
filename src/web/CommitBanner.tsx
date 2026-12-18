import { useEffect } from 'react';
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
  const diagnosis =
    banner.diagnosis !== null && banner.diagnosis.length > 0
      ? banner.diagnosis
      : banner.origin === 'mutation'
        ? 'Policy mutation'
        : '—';
  return (
    <div className="commit-banner" role="status">
      <div className="commit-banner-title">New controller live</div>
      <div className="commit-banner-diagnosis">{diagnosis}</div>
      <div className="commit-banner-tags">
        <span className="tag commit-origin">{banner.origin}</span>
        <span className="tag commit-provider">{banner.providerLabel}</span>
      </div>
    </div>
  );
}
