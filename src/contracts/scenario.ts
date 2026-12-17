export type Item = 'iron_ore' | 'copper_ore' | 'plate' | 'wire' | 'gear' | 'module';
export type MachineKind = 'mine' | 'smelter' | 'refinery' | 'mill' | 'assembly' | 'dock';

export type MachineId = string;
export type LaneId = string;
export type CrossingId = string;
export type SensorId = string;

export interface Scenario {
  id: string;
  version: number;
  grid: { w: number; h: number };
  nodes: { id: string; x: number; y: number }[];
  edges: EdgeDef[];
  crossings: { id: string; edges: string[] }[];
  machines: MachineDef[];
  belts: { from: string; to: string; item: Item; intervalTicks: number }[];
  lanes: { id: string; item: Item; from: string; to: string }[];
  fleet: { haulers: number; startNode: string; cargoCap: number };
  power: { firm: number; solar: number; batteryCap: number };
  day: { lengthTicks: number; lightTicks: number };
  limits: { maxRules: number; maxConds: number; cooldownTicks: number };
}

export interface EdgeDef {
  id: string;
  from: string;
  to: string;
  lengthTicks: number;
  capacity: number;
}

export interface MachineDef {
  id: string;
  kind: MachineKind;
  node: string;
  inputs: { item: Item; qty: number }[];
  outputs: { item: Item; qty: number }[];
  cycleTicks: number;
  draw: number;
  bufferCap: number;
  serviceTicks: number;
  startsEnabled: boolean;
}
