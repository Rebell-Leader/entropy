import { useState } from 'react';
import { DebugCanvas } from './DebugCanvas';
import { FactoryScene } from './FactoryScene';
import { getClientScenario, getSimState, setClientSpeed } from './sim-client';
import { useUiStore, type SimSpeed } from './store';

export function App(): React.ReactElement {
  const [view, setView] = useState<'scene' | 'debug'>('scene');
  const tick = useUiStore((state) => state.tick);
  const speed = useUiStore((state) => state.speed);
  const providerLabel = useUiStore((state) => state.providerLabel);
  const state = getSimState();
  const scenario = getClientScenario();
  const batteryPct =
    state === null || scenario.power.batteryCap <= 0
      ? 0
      : Math.floor((state.battery * 100) / scenario.power.batteryCap);
  const isDay = tick % scenario.day.lengthTicks < scenario.day.lightTicks;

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
          battery <strong>{batteryPct}%</strong> <span className="tag">live</span>
        </div>
        <div className="metric">{isDay ? 'day' : 'night'}</div>
        <div className="metric">
          policy <strong>{state?.settings.routing ?? 'shortest'}</strong>
        </div>
        <div className="badge">{providerLabel}</div>
      </header>
      <main className="stage">
        {view === 'scene' ? <FactoryScene /> : <DebugCanvas />}
      </main>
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
        <span className="hint">factory runs live · fixture mode</span>
      </footer>
    </div>
  );
}
