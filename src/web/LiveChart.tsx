import {
  chartDomain,
  formatExportsPerMinute,
  type ChartSample,
} from './live-chart';
import { useUiStore } from './store';

const WIDTH = 1200;
const HEIGHT = 96;

function toPoints(
  samples: ChartSample[],
  startTick: number,
  endTick: number,
  xFor: (tick: number) => number,
  yFor: (value: number) => number,
): string {
  return samples
    .filter((sample) => sample.tick >= startTick && sample.tick <= endTick)
    .map((sample) => `${xFor(sample.tick).toFixed(1)},${yFor(sample.exportsPerMinute).toFixed(1)}`)
    .join(' ');
}

export function LiveChart(): React.ReactElement {
  const tick = useUiStore((state) => state.tick);
  const samples = useUiStore((state) => state.chartSamples);
  const markers = useUiStore((state) => state.chartMarkers);
  const forecasts = useUiStore((state) => state.chartForecasts);
  const { startTick, endTick } = chartDomain(tick);
  const span = Math.max(1, endTick - startTick);
  let maxValue = 1;
  for (let i = 0; i < samples.length; i++) {
    maxValue = Math.max(maxValue, samples[i]!.exportsPerMinute);
  }
  for (let i = 0; i < forecasts.length; i++) {
    const forecast = forecasts[i]!;
    for (let j = 0; j < forecast.withoutChange.length; j++) {
      maxValue = Math.max(maxValue, forecast.withoutChange[j]!.exportsPerMinute);
    }
    for (let j = 0; j < forecast.withChange.length; j++) {
      maxValue = Math.max(maxValue, forecast.withChange[j]!.exportsPerMinute);
    }
  }
  const xFor = (value: number): number => ((value - startTick) / span) * WIDTH;
  const yFor = (value: number): number => HEIGHT - (value / maxValue) * HEIGHT;
  const points = toPoints(samples, startTick, endTick, xFor, yFor);
  const visibleMarkers = markers.filter(
    (marker) => marker.tick >= startTick && marker.tick <= endTick,
  );
  const latestSample = samples.length > 0 ? samples[samples.length - 1]! : null;
  const nowX = xFor(tick);

  return (
    <section className="live-chart" aria-label="Live shipments per minute chart">
      <div className="live-chart-header">
        <strong>shipments / min</strong>
        <span>last 6 min + 4 min forecast · rolling 60 s</span>
        <span className="live-chart-current">
          live rolling{' '}
          {latestSample === null ? '…' : formatExportsPerMinute(latestSample.exportsPerMinute)}
        </span>
        <span className="live-chart-keys">
          <span className="marker-key marker-command" /> command
          <span className="marker-key marker-commit" /> commit
          <span className="dash-key dash-without" /> without the change
          <span className="dash-key dash-with" /> with the change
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
          stroke="#2a3441"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        {tick >= startTick && tick <= endTick ? (
          <line
            x1={nowX}
            y1="0"
            x2={nowX}
            y2={HEIGHT}
            stroke="#8d9aac"
            strokeWidth="1"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {forecasts.map((forecast, index) => {
          const withoutPoints = toPoints(
            forecast.withoutChange,
            startTick,
            endTick,
            xFor,
            yFor,
          );
          const withPoints = toPoints(forecast.withChange, startTick, endTick, xFor, yFor);
          return (
            <g key={`forecast-${forecast.tick}-${index}`}>
              {withoutPoints.length > 0 ? (
                <polyline
                  points={withoutPoints}
                  fill="none"
                  stroke="#8d9aac"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
              {withPoints.length > 0 ? (
                <polyline
                  points={withPoints}
                  fill="none"
                  stroke="#fdba74"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </g>
          );
        })}
        {points.length > 0 ? (
          <polyline
            points={points}
            fill="none"
            stroke="#f97316"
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
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </section>
  );
}
