import { create } from 'zustand';
import type { PlayerCommand } from '../contracts';
import type { SelectedEntity } from './interventions';

export type SimSpeed = 0 | 1 | 2 | 4;

export interface ForecastPreview {
  label: string;
  command: PlayerCommand;
  baselineExports: number;
  previewExports: number;
  horizon: number;
}

interface UiState {
  tick: number;
  speed: SimSpeed;
  providerLabel: string;
  selectedEntity: SelectedEntity;
  forecast: number | null;
  forecastHorizon: number;
  preview: ForecastPreview | null;
  message: string | null;
  setTick: (tick: number) => void;
  setSpeed: (speed: SimSpeed) => void;
  selectEntity: (entity: SelectedEntity) => void;
  setForecast: (exports: number | null) => void;
  setPreview: (preview: ForecastPreview | null) => void;
  setMessage: (message: string | null) => void;
  reset: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  tick: 0,
  speed: 1,
  providerLabel: 'fixture',
  selectedEntity: { kind: 'crossing', id: 'bridge_central' },
  forecast: null,
  forecastHorizon: 1200,
  preview: null,
  message: null,
  setTick: (tick) => set({ tick }),
  setSpeed: (speed) => set({ speed }),
  selectEntity: (selectedEntity) =>
    set({ selectedEntity, preview: null, message: null }),
  setForecast: (forecast) => set({ forecast }),
  setPreview: (preview) => set({ preview }),
  setMessage: (message) => set({ message }),
  reset: () =>
    set({
      tick: 0,
      speed: 1,
      selectedEntity: { kind: 'crossing', id: 'bridge_central' },
      forecast: null,
      preview: null,
      message: null,
    }),
}));
