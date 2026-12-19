import type { Settings } from '../contracts';

export interface ControllerRevertedLog {
  type: 'controller.reverted';
  tick: number;
  fromId: string;
  toId: string;
  reason: string;
}

export interface ControllerChangeLog {
  type: 'controller.change';
  tick: number;
  before: Settings;
  after: Settings;
}

export type SimHostLog = ControllerRevertedLog | ControllerChangeLog;
