import { useEffect, useState } from 'react';
import { CandidateTray } from './CandidateTray';
import { CodeView } from './CodeView';
import { CommitBanner } from './CommitBanner';
import { DebugCanvas } from './DebugCanvas';
import { FactoryScene } from './FactoryScene';
import { LiveChart } from './LiveChart';
import {
  FORECAST_HORIZON,
  crossingQueueCount,
  forecastExports,
  presetsFor,
  type InterventionPreset,
} from './interventions';
import {
  disposeSearchClient,
  providerFooterHint,
  refreshProviderLabel,
  triggerClientSearch,
} from './search-client';
import {
  appendRunLog,
  downloadRunLog,
  replayClientRunLog,
} from './run-log';
import {
  ITEM_ORDER,
  entityDisplayName,
  itemColor,
  itemLabel,
} from './scene-utils';
import {
  getClientHost,
  getClientScenario,
  getSimState,
  onEffectExpired,
  recordChartCommand,
  setClientSpeed,
} from './sim-client';
import { useUiStore, type SimSpeed } from './store';

let commandSequence = 0;

export function App(): React.ReactElement {
  const [view, setView] = useState<'scene' | 'debug'>('scene');
  const [codeOpen, setCodeOpen] = useState(true);
  const tick = useUiStore((state) => state.tick);
  const speed = useUiStore((state) => state.speed);
  const providerLabel = useUiStore((state) => state.providerLabel);
  const selectedEntity = useUiStore((state) => state.selectedEntity);
  const forecast = useUiStore((state) => state.forecast);
  const preview = useUiStore((state) => state.preview);
  const message = useUiStore((state) => state.message);
  const timeToFixSeconds = useUiStore((state) => state.timeToFixSeconds);
  const commitForecast = useUiStore((state) => state.commitForecast);
  const runLogCount = useUiStore((state) => state.runLogCount);
  const replayStatus = useUiStore((state) => state.replayStatus);
  const replayMessage = useUiStore((state) => state.replayMessage);
  const lastCommandAt = useUiStore((state) => state.lastCommandAt);
  const chartSamples = useUiStore((state) => state.chartSamples);
  const liveExportsPerMinute =
    chartSamples.length > 0 ? chartSamples[chartSamples.length - 1]!.exportsPerMinute : null;
  const scenario = getClientScenario();
  const state = getSimState();
  const batteryPct =
    state === null || scenario.power.batteryCap <= 0
      ? 0
      : Math.min(100, Math.max(0, Math.floor((state.battery * 100) / scenario.power.batteryCap)));
  const isDay = tick % scenario.day.lengthTicks < scenario.day.lightTicks;
  const presets = presetsFor(scenario, selectedEntity);
  const centralQueue =
    state === null ? 0 : crossingQueueCount(scenario, state, 'bridge_central');
  const southQueue =
    state === null ? 0 : crossingQueueCount(scenario, state, 'bridge_south');

  useEffect(() => {
    const current = getSimState();
    if (current === null) return;
    let cancelled = false;
    void forecastExports(scenario, current).then((value) => {
      if (!cancelled) useUiStore.getState().setForecast(value);
    });
    return () => {
      cancelled = true;
    };
  }, [scenario]);

  useEffect(() => {
    void refreshProviderLabel();
    const unsubscribe = onEffectExpired(() => {
      void triggerClientSearch();
    });
    return () => {
      unsubscribe();
      disposeSearchClient();
    };
  }, []);

  async function handlePreset(preset: InterventionPreset): Promise<void> {
    const current = getSimState();
    if (current === null) return;
    useUiStore.getState().setMessage('computing forecast…');
    useUiStore.getState().setPreview(null);
    try {
      const baselineExports = await forecastExports(scenario, current);
      const previewExports = await forecastExports(scenario, current, preset.command);
      useUiStore.getState().setPreview({
        label: preset.label,
        command: preset.command,
        baselineExports,
        previewExports,
        horizon: FORECAST_HORIZON,
      });
      useUiStore.getState().setMessage(null);
    } catch (error) {
      useUiStore.getState().setMessage(
        `forecast failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async function handleConfirm(): Promise<void> {
    const currentPreview = useUiStore.getState().preview;
    const host = getClientHost();
    const current = getSimState();
    if (currentPreview === null || host === null || current === null) return;
    commandSequence += 1;
    const envelope = {
      id: `ui-command-${Date.now()}-${commandSequence}`,
      expectedRevision: current.revision,
      cmd: currentPreview.command,
    };
    const result = await host.command(envelope);
    appendRunLog({ type: 'command', tick: current.tick, envelope, result });
    if (result.ok) {
      useUiStore.getState().markCommandAccepted(performance.now());
      recordChartCommand(current.tick);
      useUiStore.getState().setMessage(`accepted · effective tick ${result.effectiveTick}`);
      useUiStore.getState().setForecast(currentPreview.previewExports);
      useUiStore.getState().setPreview(null);
      void triggerClientSearch();
    } else {
      useUiStore.getState().setMessage(`rejected: ${result.reason}`);
    }
  }

  function handleCancel(): void {
    useUiStore.getState().setPreview(null);
    useUiStore.getState().setMessage(null);
  }

  return (
    <div className="app-shell">
      <header className="top-strip">
        <div className="brand">ENTROPY · Split River Works</div>
        <div className="metric">
          tick <strong>{tick}</strong> <span className="tag">live</span>
        </div>
        <div className="metric">
          exports <strong>{state?.exports ?? 0}</strong> <span className="tag">live</span>
        </div>
        <div className="metric">
          exports/min <strong>{liveExportsPerMinute ?? '…'}</strong>{' '}
          <span className="tag">live</span>
        </div>
        <div className="metric">
          battery <strong>{batteryPct}%</strong>
          <span className="battery-bar">
            <span className="battery-fill" style={{ width: `${batteryPct}%` }} />
          </span>
          <span className="tag">live</span>
        </div>
        <div className="metric">
          Central bridge queue <strong>{centralQueue}</strong> <span className="tag">live</span>
        </div>
        <div className="metric">
          South bridge queue <strong>{southQueue}</strong> <span className="tag">live</span>
        </div>
        {commitForecast !== null ? (
          commitForecast.actualExports !== null ? (
            <div className="metric">
              actual <strong>{commitForecast.actualExports}</strong>/{commitForecast.horizon}{' '}
              <span className="tag">live</span>
            </div>
          ) : (
            <div className="metric">
              next 4 min forecast{' '}
              <strong>{commitForecast.forecastExports}</strong>/{commitForecast.horizon}{' '}
              <span className="tag">forecast</span>
            </div>
          )
        ) : (
          <div className="metric">
            next 4 min forecast <strong>{forecast ?? '…'}</strong>/{FORECAST_HORIZON}{' '}
            <span className="tag">forecast</span>
          </div>
        )}
        <div className="metric">
          time to fix{' '}
          <strong>{timeToFixSeconds === null ? '—' : `${timeToFixSeconds.toFixed(2)}s`}</strong>{' '}
          <span className="tag">live</span>
        </div>
        <div className="metric">{isDay ? 'day' : 'night'}</div>
        <div className="metric">
          policy <strong>{state?.settings.routing ?? 'shortest'}</strong>
        </div>
        <div className="badge">{providerLabel}</div>
      </header>
      <main className={`stage ${codeOpen ? '' : 'code-collapsed'}`}>
        <aside className="intervention-panel">
          {lastCommandAt === null ? (
            <div className="first-visit">Pick something to disrupt</div>
          ) : null}
          <div className="panel-title">
            Selected {selectedEntity.kind} ·{' '}
            <strong>{entityDisplayName(selectedEntity.kind, selectedEntity.id)}</strong>
          </div>
          <div className="preset-list">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={preview?.label === preset.label ? 'active' : ''}
                onClick={() => void handlePreset(preset)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          {preview !== null ? (
            <div className="preview-box">
              <div className="preview-title">{preview.label}</div>
              <div>
                baseline forecast <strong>+{preview.baselineExports}</strong> →{' '}
                <strong>+{preview.previewExports}</strong> over {preview.horizon} ticks (next 4
                min) <span className="tag">forecast</span>
              </div>
              {selectedEntity.kind === 'crossing' ? (
                <div>
                  queue now{' '}
                  <strong>
                    {crossingQueueCount(scenario, state ?? getSimState()!, selectedEntity.id)}
                  </strong>{' '}
                  <span className="tag">live</span>
                </div>
              ) : null}
              <div className="preview-actions">
                <button type="button" className="confirm" onClick={() => void handleConfirm()}>
                  Confirm
                </button>
                <button type="button" onClick={handleCancel}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {message !== null ? <div className="message">{message}</div> : null}
        </aside>
        <div className="canvas-column">
          {view === 'scene' ? <FactoryScene /> : <DebugCanvas />}
          <CommitBanner />
          <div className="item-legend">
            {ITEM_ORDER.map((item) => (
              <span key={item} className="legend-item">
                <span className="swatch" style={{ background: itemColor(item) }} />
                {itemLabel(item)}
              </span>
            ))}
          </div>
        </div>
        <CodeView open={codeOpen} onToggle={() => setCodeOpen((open) => !open)} />
      </main>
      <LiveChart />
      <CandidateTray />
      <footer className="controls">
        <button type="button" onClick={() => setClientSpeed(speed === 0 ? 1 : 0)}>
          {speed === 0 ? 'Run' : 'Pause'}
        </button>
        {([1, 2, 4] as SimSpeed[]).map((value) => (
          <button
            key={value}
            type="button"
            className={speed === value ? 'active' : ''}
            onClick={() => setClientSpeed(value)}
          >
            {value}x
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            useUiStore.getState().markCommandAccepted(performance.now());
            void triggerClientSearch();
          }}
        >
          Search now
        </button>
        <button
          type="button"
          className={view === 'scene' ? 'active' : ''}
          onClick={() => setView('scene')}
        >
          3D scene
        </button>
        <button
          type="button"
          className={view === 'debug' ? 'active' : ''}
          onClick={() => setView('debug')}
        >
          2D debug
        </button>
        <button type="button" onClick={() => downloadRunLog()}>
          Download log ({runLogCount})
        </button>
        <button type="button" onClick={() => void replayClientRunLog()}>
          Replay log
        </button>
        {replayMessage !== null ? (
          <span className={`replay-status replay-${replayStatus}`}>{replayMessage}</span>
        ) : null}
        <span className="hint">{providerFooterHint(providerLabel)}</span>
      </footer>
    </div>
  );
}
