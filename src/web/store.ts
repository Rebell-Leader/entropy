import { create } from 'zustand';

export type SimSpeed = 0 | 1 | 2 | 4;

interface UiState {
  tick: number;
  speed: SimSpeed;
  providerLabel: string;
  setTick: (tick: number) => void;
  setSpeed: (speed: SimSpeed) => void;
  reset: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  tick: 0,
  speed: 1,
  providerLabel: 'fixture',
  setTick: (tick) => set({ tick }),
  setSpeed: (speed) => set({ speed }),
  reset: () => set({ tick: 0, speed: 1 }),
}));
