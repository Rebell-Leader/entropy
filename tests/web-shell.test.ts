import { describe, expect, it } from 'vitest';
import { fork } from '../src/sim';
import { buildSplitRiverWarmStart } from '../src/scenarios/split-river';
import {
  getClientScenario,
  getSimState,
  setClientSpeed,
  startClientSim,
  stepClientSim,
  stopClientSim,
} from '../src/web/sim-client';
import { useUiStore } from '../src/web/store';

describe('web app shell state (WP5 step 1)', () => {
  it('wires LocalSimHost into the UI store and advances live state', async () => {
    const snapshot = fork(buildSplitRiverWarmStart(1));
    await startClientSim({ snapshot, speed: 0 });
    expect(getClientScenario().id).toBe('split-river');
    expect(getSimState()?.tick).toBe(2400);
    expect(useUiStore.getState().tick).toBe(2400);
    expect(useUiStore.getState().speed).toBe(0);

    stepClientSim();
    expect(getSimState()?.tick).toBe(2401);
    expect(useUiStore.getState().tick).toBe(2401);

    setClientSpeed(2);
    expect(useUiStore.getState().speed).toBe(2);
    setClientSpeed(0);
    expect(useUiStore.getState().speed).toBe(0);

    stopClientSim();
    expect(getSimState()).toBeNull();
    expect(useUiStore.getState().tick).toBe(0);
  });
});
