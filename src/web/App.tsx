import { useEffect, useRef, useState } from 'react';
import type { PlayerCommand, RolloutCommand } from '../contracts';
import { resilience } from '../search';
import { CandidateTray } from './CandidateTray';
import { CodeView } from './CodeView';
import { CommitBanner } from './CommitBanner';
import { DebugCanvas } from './DebugCanvas';
import { FactoryScene } from './FactoryScene';
import { LiveChart } from './LiveChart';
import { RoundCard } from './RoundCard';
import { StartPanel, sidePanelHeading } from './StartPanel';
import { formatExportsPerMinute } from './live-chart';
import { requestCommand } from './command-client';
import {
  FORECAST_HORIZON,
  crossingQueueCount,
  describeCommand,
  forecastExports,
  presetsFor,
  type InterventionPreset,
} from './interventions';
import {
  disposeSearchClient,
  evaluateClientCounterfactual,
  evaluateClientReference,
  providerFooterHint,
  refreshProviderLabel,
  triggerClientSearch,
} from './search-client';
import {
  appendRunLog,
  downloadRunLog,
  getRunLogRecords,
  replayClientRunLog,
} from './run-log';
import {
  ROUND_INTERVENTIONS,
  ROUND_TICKS,
  roundInterventionsLeft,
  roundSecondsLeft,
  summarizeRoundFromLog,
  type RoundSummary,
} from './round';
import { roundChartValues } from './round-chart';
import { rewriteDeploymentSentence } from './rewrite-copy';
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
  resetClientSim,
  setClientSpeed,
} from './sim-client';
import { useUiStore, type SimSpeed } from './store';

let commandSequence = 0;

export function App(): React.ReactElement {
  const [view, setView] = useState<'scene' | 'debug'>('scene');
  const [codeOpen, setCodeOpen] = useState(false);
  const [commandText, setCommandText] = useState('');
  const [commandBusy, setCommandBusy] = useState(false);
  const [commandClarify, setCommandClarify] = useState<string | null>(null);
  const [commandOptions, setCommandOptions] = useState<PlayerCommand[]>([]);
  const [startPanelOpen, setStartPanelOpen] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const finishingRoundRef = useRef(false);
  const counterfactualSeqRef = useRef(0);
  const tick = useUiStore((state) => state.tick);
  const speed = useUiStore((state) => state.speed);
  const providerLabel = useUiStore((state) => state.providerLabel);
  const lowDetail = useUiStore((state) => state.lowDetail);
  const modelUnavailable = useUiStore((state) => state.modelUnavailable);
  const selectedCandidateId = useUiStore((state) => state.selectedCandidateId);
  const selectedEntity = useUiStore((state) => state.selectedEntity);
  const forecast = useUiStore((state) => state.forecast);
  const preview = useUiStore((state) => state.preview);
  const message = useUiStore((state) => state.message);
  const timeToFixSeconds = useUiStore((state) => state.timeToFixSeconds);
  const commitForecast = useUiStore((state) => state.commitForecast);
  const runLogCount = useUiStore((state) => state.runLogCount);
  const replayStatus = useUiStore((state) => state.replayStatus);
  const replayMessage = useUiStore((state) => state.replayMessage);
  const roundStatus = useUiStore((state) => state.roundStatus);
  const roundStartTick = useUiStore((state) => state.roundStartTick);
  const roundEndTick = useUiStore((state) => state.roundEndTick);
  const roundReferenceByWindow = useUiStore((state) => state.roundReferenceByWindow);
  const roundUnchangedByWindow = useUiStore((state) => state.roundUnchangedByWindow);
  const rewrites = useUiStore((state) => state.rewrites);
  const roundInterventions = useUiStore((state) => state.roundInterventions);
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
  const roundActive = roundStatus === 'active';
  const roundRunning = roundStatus === 'active' || roundStatus === 'preparing';
  const roundLocked = roundRunning;
  const interventionsLeft = roundInterventionsLeft(roundInterventions.length);
  const interventionsExhausted = roundActive && interventionsLeft <= 0;
  const roundSeconds =
    roundStartTick !== null && roundEndTick !== null
      ? roundSecondsLeft(tick, roundEndTick)
      : 0;
  const roundShipments =
    roundActive &&
    roundStartTick !== null &&
    roundEndTick !== null &&
    roundReferenceByWindow !== null
      ? roundChartValues(
          getRunLogRecords(),
          roundStartTick,
          roundEndTick,
          roundReferenceByWindow,
          roundUnchangedByWindow,
          Math.min(Math.max(tick, roundStartTick), roundEndTick),
          state?.exports ?? null,
        )
      : null;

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
    setCodeOpen(selectedCandidateId !== null);
  }, [selectedCandidateId]);

  useEffect(() => {
    if (roundStatus !== 'active' || roundEndTick === null) return;
    if (tick < roundEndTick) return;
    if (finishingRoundRef.current) return;
    finishingRoundRef.current = true;
    void finishRoundNow();
  }, [tick, roundStatus, roundEndTick]);

  useEffect(() => {
    void refreshProviderLabel();
    const unsubscribe = onEffectExpired((_state, expired) => {
      useUiStore.getState().setRoundSearchInterventionId(null);
      const reopening = expired.find(
        (effect) => effect.kind === 'close_crossing' && effect.target !== null,
      );
      if (reopening !== undefined && reopening.target !== null) {
        void triggerClientSearch({
          kind: 'reopening',
          at: performance.now(),
          crossingId: reopening.target,
        });
      } else {
        void triggerClientSearch({ kind: 'scheduled', at: performance.now() });
      }
    });
    return () => {
      unsubscribe();
      disposeSearchClient();
    };
  }, []);

  async function refreshRoundCounterfactual(commands: RolloutCommand[]): Promise<void> {
    counterfactualSeqRef.current += 1;
    const seq = counterfactualSeqRef.current;
    try {
      const windows = await evaluateClientCounterfactual(getClientScenario(), commands, 1);
      if (seq === counterfactualSeqRef.current) {
        useUiStore.getState().setRoundUnchangedByWindow(windows);
      }
    } catch {
      // Keep the previous counterfactual when the rollout worker is unavailable.
    }
  }

  async function previewCommand(command: PlayerCommand, label: string): Promise<void> {
    const current = getSimState();
    if (current === null) return;
    useUiStore.getState().setMessage('computing forecast…');
    useUiStore.getState().setPreview(null);
    try {
      const baselineExports = await forecastExports(scenario, current);
      const previewExports = await forecastExports(scenario, current, command);
      useUiStore.getState().setPreview({
        label,
        command,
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

  async function handlePreset(preset: InterventionPreset): Promise<void> {
    await previewCommand(preset.command, preset.label);
  }

  async function handleCommandText(textOverride?: string): Promise<void> {
    const text = (textOverride ?? commandText).trim();
    if (text.length === 0) return;
    setCommandBusy(true);
    setCommandClarify(null);
    setCommandOptions([]);
    try {
      const response = await requestCommand(text, selectedEntity, scenario);
      if ('command' in response) {
        await previewCommand(
          response.command,
          `${describeCommand(response.command)} — “${text}”`,
        );
      } else {
        setCommandClarify(response.clarify);
        setCommandOptions(response.options);
      }
    } catch (error) {
      setCommandClarify(error instanceof Error ? error.message : String(error));
    } finally {
      setCommandBusy(false);
    }
  }

  async function handleConfirm(): Promise<void> {
    const currentPreview = useUiStore.getState().preview;
    const host = getClientHost();
    const current = getSimState();
    if (currentPreview === null || host === null || current === null) return;
    const roundState = useUiStore.getState();
    if (
      roundState.roundStatus === 'active' &&
      roundState.roundInterventions.length >= ROUND_INTERVENTIONS
    ) {
      useUiStore.getState().setMessage('no interventions left this round');
      return;
    }
    commandSequence += 1;
    const envelope = {
      id: `ui-command-${Date.now()}-${commandSequence}`,
      expectedRevision: current.revision,
      cmd: currentPreview.command,
    };
    const result = await host.command(envelope);
    appendRunLog({ type: 'command', tick: current.tick, envelope, result });
    if (result.ok) {
      const acceptedAt = performance.now();
      useUiStore.getState().markCommandAccepted(acceptedAt);
      const activeRound = useUiStore.getState().roundStatus === 'active';
      if (activeRound) {
        const label = describeCommand(currentPreview.command);
        const interventionId = `round-intervention-${commandSequence}`;
        useUiStore.getState().recordRoundIntervention({
          id: interventionId,
          tick: current.tick,
          effectiveTick: result.effectiveTick,
          label,
          command: currentPreview.command,
          startedAt: acceptedAt,
        });
        useUiStore.getState().setRoundSearchInterventionId(interventionId);
        appendRunLog({
          type: 'round.intervention',
          id: interventionId,
          tick: current.tick,
          effectiveTick: result.effectiveTick,
          label,
          command: currentPreview.command,
        });
        const updatedInterventions = useUiStore.getState().roundInterventions;
        const commands: RolloutCommand[] = updatedInterventions.map((entry) => ({
          tick: entry.effectiveTick,
          cmd: entry.command,
        }));
        void refreshRoundCounterfactual(commands);
      } else {
        useUiStore.getState().setRoundSearchInterventionId(null);
      }
      recordChartCommand(current.tick);
      useUiStore.getState().setMessage(`accepted · effective tick ${result.effectiveTick}`);
      useUiStore.getState().setForecast(currentPreview.previewExports);
      useUiStore.getState().setPreview(null);
      void triggerClientSearch({ kind: 'player', at: acceptedAt });
    } else {
      useUiStore.getState().setMessage(`rejected: ${result.reason}`);
    }
  }

  function handleCancel(): void {
    useUiStore.getState().setPreview(null);
    useUiStore.getState().setMessage(null);
  }

  async function finishRoundNow(): Promise<void> {
    const endTick = useUiStore.getState().roundEndTick;
    if (endTick === null) {
      finishingRoundRef.current = false;
      return;
    }
    getClientHost()?.setSpeed(0);
    disposeSearchClient();
    const baseSummary = summarizeRoundFromLog(getRunLogRecords());
    if (baseSummary === null) {
      finishingRoundRef.current = false;
      return;
    }
    const referenceByWindow = useUiStore.getState().roundReferenceByWindow ?? [];
    const interventions = useUiStore.getState().roundInterventions;
    const commands = interventions.map((entry) => ({
      tick: entry.effectiveTick,
      cmd: entry.command,
    }));
    counterfactualSeqRef.current += 1;
    const seq = counterfactualSeqRef.current;
    let unchangedWindows = useUiStore.getState().roundUnchangedByWindow;
    try {
      const fresh = await evaluateClientCounterfactual(getClientScenario(), commands, 1);
      unchangedWindows = fresh;
      if (seq === counterfactualSeqRef.current) {
        useUiStore.getState().setRoundUnchangedByWindow(fresh);
      }
    } catch {
      // Keep the last counterfactual computed after an accepted disruption.
    }
    let withoutRewritesPercent: number | null = null;
    let withoutRewritesWorstStretchPercent: number | null = null;
    let unchangedShipments: number | null = null;
    if (unchangedWindows !== null) {
      const score = resilience(unchangedWindows, referenceByWindow);
      withoutRewritesPercent = score.percent;
      withoutRewritesWorstStretchPercent = score.worstStretchPercent;
      unchangedShipments = unchangedWindows.reduce((sum, value) => sum + value, 0);
    }
    disposeSearchClient();
    const summary: RoundSummary = {
      ...baseSummary,
      withoutRewritesPercent,
      withoutRewritesWorstStretchPercent,
      unchangedShipments,
    };
    appendRunLog({ type: 'round.end', tick: endTick, ...summary });
    useUiStore.getState().finishRound(summary);
    setClientSpeed(0);
    finishingRoundRef.current = false;
  }

  async function handleReset(): Promise<void> {
    finishingRoundRef.current = false;
    setMoreOpen(false);
    disposeSearchClient();
    await resetClientSim();
    useUiStore.getState().setMessage(null);
    setStartPanelOpen(true);
  }

  async function handleStartRound(): Promise<void> {
    if (useUiStore.getState().roundStatus === 'preparing') return;
    setStartPanelOpen(false);
    setMoreOpen(false);
    finishingRoundRef.current = false;
    disposeSearchClient();
    useUiStore.getState().setSpeed(0);
    await resetClientSim();
    useUiStore.getState().beginRound();
    try {
      const referenceByWindow = await evaluateClientReference(getClientScenario(), 1);
      const current = getSimState();
      const startTick = current?.tick ?? 2400;
      const endTick = startTick + ROUND_TICKS;
      counterfactualSeqRef.current += 1;
      useUiStore.getState().activateRound({
        startTick,
        endTick,
        referenceByWindow,
        startedAt: performance.now(),
      });
      appendRunLog({
        type: 'round.start',
        tick: startTick,
        endTick,
        seed: 1,
        referenceByWindow,
        interventionsAllowed: ROUND_INTERVENTIONS,
      });
      setClientSpeed(1);
    } catch (error) {
      useUiStore.setState({ roundStatus: 'idle' });
      useUiStore.getState().setMessage(
        `round reference failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      setClientSpeed(1);
    }
  }

  return (
    <div className="app-shell">
      <header className="top-strip">
        <div className="brand">ENTROPY · Split River Works</div>
        <div className="metric">
          tick <strong>{tick}</strong> <span className="tag">live</span>
        </div>
        <div className="metric">
          shipments <strong>{state?.exports ?? 0}</strong> <span className="tag">live</span>
        </div>
        <div className="metric">
          shipments/min{' '}
          <strong>
            {liveExportsPerMinute === null
              ? '…'
              : formatExportsPerMinute(liveExportsPerMinute)}
          </strong>{' '}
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
        {!roundRunning ? (
          commitForecast !== null ? (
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
          )
        ) : null}
        <div className="metric">
          time to fix{' '}
          <strong>{timeToFixSeconds === null ? '—' : `${timeToFixSeconds.toFixed(2)}s`}</strong>{' '}
          <span className="tag">live</span>
        </div>
        {roundStatus === 'preparing' ? (
          <div className="metric round-metric">
            chaos round <strong>preparing…</strong>
          </div>
        ) : null}
        {roundActive ? (
          <div className="metric round-metric">
            interventions left <strong>{interventionsLeft}</strong> · time left{' '}
            <strong>{roundSeconds}s</strong> · shipped{' '}
            <strong>{roundShipments === null ? '…' : roundShipments.actual}</strong> ·
            unchanged factory{' '}
            <strong>{roundShipments === null ? '…' : roundShipments.unchanged}</strong> ·
            normal <strong>{roundShipments === null ? '…' : roundShipments.normal}</strong>{' '}
            <span className="tag">live</span>
          </div>
        ) : null}
        <div className="metric">{isDay ? 'day' : 'night'}</div>
        {!roundRunning ? (
          <div className="metric">
            policy <strong>{state?.settings.routing ?? 'shortest'}</strong>
          </div>
        ) : null}
        {modelUnavailable ? <div className="badge badge-model">model unavailable</div> : null}
        <div className="badge">{providerLabel}</div>
      </header>
      <main className={`stage ${codeOpen ? '' : 'code-collapsed'}`}>
        <aside className="intervention-panel">
          <div className="first-visit">
            {sidePanelHeading(roundActive, interventionsLeft)}
          </div>
          <div className="rewrites-list">
            <div className="panel-title">Rewrites</div>
            <div className="rewrites-scroll">
              {rewrites.length === 0 ? (
                <div className="rewrite-empty">No rewrites yet</div>
              ) : (
                rewrites
                  .slice(-4)
                  .reverse()
                  .map((entry) => (
                    <div
                      key={`${entry.controllerId}-${entry.number}`}
                      className="rewrite-entry"
                    >
                      {rewriteDeploymentSentence(entry)}
                    </div>
                  ))
              )}
            </div>
          </div>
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
                disabled={interventionsExhausted}
                onClick={() => void handlePreset(preset)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="text-command">
            <div className="panel-title">Text command</div>
            <textarea
              value={commandText}
              onChange={(event) => setCommandText(event.target.value)}
              placeholder="e.g. close the central bridge for a minute"
              rows={2}
              maxLength={500}
            />
            <button
              type="button"
              disabled={
                commandBusy || interventionsExhausted || commandText.trim().length === 0
              }
              onClick={() => void handleCommandText()}
            >
              {commandBusy ? 'parsing…' : 'Preview command'}
            </button>
            {commandClarify !== null ? (
              <div className="clarify-box">
                <div>{commandClarify}</div>
                {commandOptions.length > 0 ? (
                  <div className="clarify-options">
                    {commandOptions.map((option, index) => (
                      <button
                        key={`${option.kind}-${index}`}
                        type="button"
                        onClick={() =>
                          void previewCommand(
                            option,
                            `${describeCommand(option)} — “${commandText}”`,
                          )
                        }
                      >
                        {describeCommand(option)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
          {preview !== null ? (
            <div className="preview-box">
              <div className="preview-title">{preview.label}</div>
              <div>
                baseline forecast <strong>+{preview.baselineExports}</strong> →{' '}
                <strong>+{preview.previewExports}</strong> over {preview.horizon} ticks (next 4
                min) <span className="tag">forecast</span>
              </div>
              {preview.command.kind === 'close_crossing' ? (
                <div>
                  {entityDisplayName('crossing', preview.command.target)} queue now{' '}
                  <strong>
                    {crossingQueueCount(
                      scenario,
                      state ?? getSimState()!,
                      preview.command.target,
                    )}
                  </strong>{' '}
                  <span className="tag">live</span>
                </div>
              ) : null}
              <div className="preview-actions">
                <button
                  type="button"
                  className="confirm"
                  disabled={interventionsExhausted}
                  onClick={() => void handleConfirm()}
                >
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
          {startPanelOpen ? (
            <StartPanel
              onStartRound={() => void handleStartRound()}
              onFreePlay={() => setStartPanelOpen(false)}
            />
          ) : null}
          <div className="item-legend">
            {ITEM_ORDER.map((item) => (
              <span key={item} className="legend-item">
                <span className="swatch" style={{ background: itemColor(item) }} />
                {itemLabel(item)}
              </span>
            ))}
          </div>
          <RoundCard onPlayAgain={() => void handleStartRound()} />
        </div>
        <CodeView open={codeOpen} onToggle={() => setCodeOpen((open) => !open)} />
      </main>
      <LiveChart />
      <CandidateTray />
      <footer className="controls">
        <button
          type="button"
          disabled={roundLocked}
          onClick={() => setClientSpeed(speed === 0 ? 1 : 0)}
        >
          {speed === 0 ? 'Run' : 'Pause'}
        </button>
        <select
          className="speed-select"
          aria-label="Speed"
          value={speed === 0 ? 1 : speed}
          disabled={roundLocked}
          onChange={(event) => setClientSpeed(Number(event.target.value) as SimSpeed)}
        >
          {([1, 2, 4] as SimSpeed[]).map((value) => (
            <option key={value} value={value}>
              {value}x
            </option>
          ))}
        </select>
        <button
          type="button"
          className="primary"
          disabled={roundStatus === 'preparing' || roundStatus === 'active'}
          onClick={() => void handleStartRound()}
        >
          Chaos round
        </button>
        <button
          type="button"
          onClick={() => {
            useUiStore.getState().setRoundSearchInterventionId(null);
            void triggerClientSearch({ kind: 'search_now', at: performance.now() });
          }}
        >
          Search now
        </button>
        <button
          type="button"
          onClick={() => setView(view === 'scene' ? 'debug' : 'scene')}
          title="Toggle 3D scene / 2D debug"
        >
          {view === 'scene' ? '2D debug' : '3D scene'}
        </button>
        <div className="more-wrap">
          <button
            type="button"
            className={moreOpen ? 'active' : ''}
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((open) => !open)}
          >
            More
          </button>
          {moreOpen ? (
            <div className="more-menu" role="menu">
              <button
                type="button"
                className={lowDetail ? 'active' : ''}
                onClick={() => {
                  useUiStore.getState().setLowDetail(!lowDetail);
                  setMoreOpen(false);
                }}
                title="Turn off shadows and chimney smoke"
              >
                Low detail
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadRunLog();
                  setMoreOpen(false);
                }}
              >
                Download log ({runLogCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  void replayClientRunLog();
                }}
              >
                Replay log
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  void handleReset();
                }}
              >
                Reset factory
              </button>
            </div>
          ) : null}
        </div>
        {replayMessage !== null ? (
          <span className={`replay-status replay-${replayStatus}`}>{replayMessage}</span>
        ) : null}
        <span className="hint">{providerFooterHint(providerLabel)}</span>
      </footer>
    </div>
  );
}
