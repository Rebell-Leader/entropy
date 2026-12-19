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
      <h2 className="round-card-headline">{model.line1}</h2>
      <p className="round-card-without">{model.line2}</p>
      <div className="round-card-bars">
        {model.bars.map((bar) => (
          <div className="round-bar-row" key={bar.key}>
            <span>{bar.label}</span>
            <div className="round-bar-track">
              <div
                className={`round-bar-fill round-bar-${bar.key}`}
                style={{ width: `${bar.widthPercent}%` }}
              />
            </div>
            <strong>{bar.value}</strong>
          </div>
        ))}
      </div>
      <p className="round-card-first">{model.firstRewrite}</p>
      <p className="round-card-rewrites">{model.rewritesDeployed}</p>
      <p className="round-card-small">{model.smallLine}</p>
      <div className="round-card-actions">
        <button type="button" className="confirm" onClick={onPlayAgain}>
          Try to do more damage
        </button>
        <button type="button" onClick={() => downloadRunLog()}>
          Download log
        </button>
      </div>
    </section>
  );
}
