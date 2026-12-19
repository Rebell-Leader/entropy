import { roundCardModel } from './round';
import { downloadRunLog } from './run-log';
import { useUiStore } from './store';

export function RoundCard({
  onPlayAgain,
}: {
  onPlayAgain: () => void;
}): React.ReactElement | null {
  const roundStatus = useUiStore((state) => state.roundStatus);
  const summary = useUiStore((state) => state.roundSummary);
  if (roundStatus !== 'ended' || summary === null) return null;
  const model = roundCardModel(summary);
  return (
    <section className="round-card" role="dialog" aria-label="Chaos round result">
      <div className="round-card-eyebrow">Chaos round</div>
      <h2 className="round-card-headline">{model.headline}</h2>
      <p className="round-card-without">{model.withoutRewritesHeadline}</p>
      <div className="round-card-stats">
        <div>
          <span>Resilience</span>
          <strong>{model.percent}</strong>
        </div>
        <div>
          <span>Worst 600 ticks</span>
          <strong>{model.worstStretch}</strong>
        </div>
        <div>
          <span>Controller commits</span>
          <strong>{model.commits}</strong>
        </div>
        <div>
          <span>Median time to first fix</span>
          <strong>{model.medianTimeToFirstFix}</strong>
          <em>{model.fixedLabel}</em>
        </div>
        <div className="round-card-tile-wide">
          <span>Without rewrites</span>
          <strong>{model.withoutRewrites}</strong>
          <em>worst 600 ticks {model.withoutRewritesWorstStretch}</em>
        </div>
      </div>
      <div className="round-card-interventions">
        <span>Interventions used</span>
        {model.interventions.length === 0 ? (
          <p>None</p>
        ) : (
          <ol>
            {model.interventions.map((label, index) => (
              <li key={`${label}-${index}`}>{label}</li>
            ))}
          </ol>
        )}
      </div>
      <div className="round-card-actions">
        <button type="button" className="confirm" onClick={onPlayAgain}>
          Play again
        </button>
        <button type="button" onClick={() => downloadRunLog()}>
          Download log
        </button>
      </div>
    </section>
  );
}
