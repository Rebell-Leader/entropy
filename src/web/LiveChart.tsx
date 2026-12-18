import {
  CHART_WINDOW_TICKS,
  ROLLING_WINDOW_TICKS,
} from './live-chart';
import { useUiStore } from './store';

const WIDTH = 1200;
const HEIGHT = 64;

export function LiveChart(): React.ReactElement {
  const tick = useUiStore((state) => state.tick);
  const samples = useUiStore((state) => state.chartSamples);
  const markers = useUiStore((state) => state.chartMarkers);
  const reference = useUiStore((state) => state.referenceExportsPerMinute);
  const endTick = Math.max(tick, ROLLING_WINDOW_TICKS);
  const startTick = Math.max(0, endTick - CHART_WINDOW_TICKS);
  const span = Math.max(1, endTick - startTick);
  let maxValue = Math.max(1, reference ?? 0);
  for (let i = 0; i < samples.length; i++) {
    maxValue = Math.max(maxValue, samples[i]!.exportsPerMinute);
  }
  const xFor = (value: number): number => ((value - startTick) / span) * WIDTH;
  const yFor = (value: number): number => HEIGHT - (value / maxValue) * HEIGHT;
  const points = samples
    .filter((sample) => sample.tick >= startTick && sample.tick <= endTick)
    .map((sample) => `${xFor(sample.tick).toFixed(1)},${yFor(sample.exportsPerMinute).toFixed(1)}`)
    .join(' ');
  const visibleMarkers = markers.filter(
    (marker) => marker.tick >= startTick && marker.tick <= endTick,
  );
  const latestSample = samples.length > 0 ? samples[samples.length - 1]! : null;

  return (
    <section className="live-chart" aria-label="Live exports per minute chart">
      <div className="live-chart-header">
        <strong>exports / min</strong>
        <span>last 6 min · rolling 60 s</span>
        <span className="live-chart-current">
          live rolling {latestSample === null ? '…' : latestSample.exportsPerMinute}
        </span>
        {reference !== null ? (
          <span className="live-chart-reference">
            <span className="dash-key" /> undisturbed reference {reference}/min
          </span>
        ) : null}
        <span className="live-chart-keys">
          <span className="marker-key marker-command" /> command
          <span className="marker-key marker-commit" /> commit
        </span>
      </div>
      <svg
        className="live-chart-svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
      >
        <line
          x1="0"
          y1={HEIGHT - 1}
          x2={WIDTH}
          y2={HEIGHT - 1}
          stroke="#1e3347"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        {reference !== null ? (
          <line
            x1="0"
            y1={yFor(reference)}
            x2={WIDTH}
            y2={yFor(reference)}
            stroke="#94a3b8"
            strokeWidth="1.2"
            strokeDasharray="7 5"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {points.length > 0 ? (
          <polyline
            points={points}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {visibleMarkers.map((marker, index) => (
          <line
            key={`${marker.tick}-${marker.kind}-${index}`}
            x1={xFor(marker.tick)}
            y1="0"
            x2={xFor(marker.tick)}
            y2={HEIGHT}
            stroke={marker.kind === 'command' ? '#ef4444' : '#22c55e'}
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </section>
  );
}
