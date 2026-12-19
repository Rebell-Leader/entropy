import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MachineDef, MachineKind } from '../contracts';
import {
  MACHINE_HEIGHT_SCALE,
  TALL_PART_HEIGHT_SCALE,
  dockDropState,
  itemColor,
  machineAccentColor,
} from './scene-utils';

const TALL_PART_SCALE = TALL_PART_HEIGHT_SCALE / MACHINE_HEIGHT_SCALE;

export interface MachineVisualProps {
  def: MachineDef;
  status: string;
  enabled: boolean;
  isDay: boolean;
  lowDetail?: boolean;
  exports?: number;
}

export type MachineBuilder = (props: MachineVisualProps) => React.ReactElement;

const CONTAINER_COLORS = ['#f97316', '#22d3ee', '#94a3b8', '#fb923c', '#cbd5e1'] as const;
const SMOKE_COUNT = 8;
const GEAR_TEETH = Array.from({ length: 8 }, (_, index) => (index / 8) * Math.PI * 2);

function toneColor(color: string, muted: boolean, dark: boolean): string {
  if (dark) return '#1b2430';
  return muted ? '#4b5563' : color;
}

function MachineWindow({
  position,
  size,
  isDay,
  dark,
}: {
  position: [number, number, number];
  size: [number, number, number];
  isDay: boolean;
  dark: boolean;
}): React.ReactElement {
  const glow = !isDay && !dark;
  return (
    <mesh position={position}>
      <boxGeometry args={size} />
      <meshStandardMaterial
        color={glow ? '#fde68a' : dark ? '#111827' : '#263547'}
        emissive={glow ? '#fbbf24' : '#000000'}
        emissiveIntensity={glow ? 1.5 : 0}
        roughness={0.35}
        metalness={0.1}
      />
    </mesh>
  );
}

function ChimneySmoke({ running }: { running: boolean }): React.ReactElement {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  const elapsed = useRef(0);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (mesh === null) return;
    if (!running) {
      elapsed.current = 0;
      mesh.count = 0;
      return;
    }
    mesh.count = SMOKE_COUNT;
    elapsed.current += delta;
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const life = (elapsed.current * 0.55 + i / SMOKE_COUNT) % 1;
      const drift = Math.sin(life * Math.PI * 2 + i) * 0.12 + life * 0.25;
      const scale = Math.max(0.02, (0.1 + life * 0.3) * (1 - life * 0.35));
      dummy.position.set(
        0.48 + drift,
        3.14 * TALL_PART_SCALE + life * 1.5,
        -0.32 + Math.cos(i) * 0.05,
      );
      dummy.scale.set(scale, scale / MACHINE_HEIGHT_SCALE, scale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      const brightness = Math.max(0, 1 - life);
      color.setRGB(0.04 + 0.56 * brightness, 0.05 + 0.6 * brightness, 0.06 + 0.66 * brightness);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, SMOKE_COUNT]}
      frustumCulled={false}
      visible={running}
    >
      <sphereGeometry args={[1, 8, 8]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.38} depthWrite={false} />
    </instancedMesh>
  );
}

function MillGear({
  running,
  color,
  hubColor,
}: {
  running: boolean;
  color: string;
  hubColor: string;
}): React.ReactElement {
  const gearRef = useRef<THREE.Group | null>(null);
  useFrame((_, delta) => {
    if (!running || gearRef.current === null) return;
    gearRef.current.rotation.z -= delta * 1.15;
  });
  return (
    <group position={[0.45, 0.62, 0.78]}>
      <group scale={[1, 1 / MACHINE_HEIGHT_SCALE, 1]}>
        <group ref={gearRef}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.24, 0.24, 0.09, 12]} />
            <meshStandardMaterial color={color} metalness={0.5} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0, 0.01]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 0.11, 8]} />
            <meshStandardMaterial color={hubColor} metalness={0.4} roughness={0.5} />
          </mesh>
          {GEAR_TEETH.map((angle, index) => (
            <mesh
              key={`tooth-${index}`}
              position={[Math.cos(angle) * 0.29, Math.sin(angle) * 0.29, 0]}
              rotation={[0, 0, angle]}
              castShadow
            >
              <boxGeometry args={[0.12, 0.08, 0.08]} />
              <meshStandardMaterial color={color} metalness={0.5} roughness={0.4} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

function RefineryTanks({
  running,
  tankColor,
  pipeColor,
}: {
  running: boolean;
  tankColor: string;
  pipeColor: string;
}): React.ReactElement {
  const tanksRef = useRef<THREE.Group | null>(null);
  useFrame((state) => {
    const group = tanksRef.current;
    if (group === null || !running) return;
    group.scale.y = 1 + Math.sin(state.clock.elapsedTime * 2.4) * 0.035;
  });
  return (
    <group>
      <group ref={tanksRef}>
        {[-0.68, 0, 0.68].map((x, index) => (
          <group key={index} position={[x, 0, 0]}>
            <mesh position={[0, 0.82, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.36, 0.36, 1.64, 14]} />
              <meshStandardMaterial color={tankColor} roughness={0.45} metalness={0.35} />
            </mesh>
            <mesh position={[0, 1.63, 0]} castShadow>
              <sphereGeometry args={[0.36, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color={tankColor} roughness={0.45} metalness={0.35} />
            </mesh>
          </group>
        ))}
      </group>
      {[0.55, 1.15].map((y, index) => (
        <mesh key={`pipe-${index}`} position={[0, y, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.07, 0.07, 1.55, 8]} />
          <meshStandardMaterial color={pipeColor} metalness={0.5} roughness={0.4} />
        </mesh>
      ))}
      <mesh position={[-0.34, 0.95, 0.2]} castShadow>
        <cylinderGeometry args={[0.055, 0.055, 0.9, 8]} />
        <meshStandardMaterial color={pipeColor} metalness={0.5} roughness={0.4} />
      </mesh>
    </group>
  );
}

function CraneArm({
  running,
  metalColor,
  hookColor,
}: {
  running: boolean;
  metalColor: string;
  hookColor: string;
}): React.ReactElement {
  const armRef = useRef<THREE.Group | null>(null);
  const phase = useRef(0);
  useFrame((_, delta) => {
    const arm = armRef.current;
    if (arm === null || !running) return;
    phase.current += delta;
    arm.rotation.y = Math.sin(phase.current * 1.1) * 0.35;
  });
  return (
    <group ref={armRef} position={[0.72, 2.31, -0.55]}>
      <mesh position={[-0.44, 0, 0]} rotation={[0, 0, 0.08]} castShadow>
        <boxGeometry args={[1.1, 0.09, 0.11]} />
        <meshStandardMaterial color={metalColor} metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[-0.88, -0.46, 0]}>
        <cylinderGeometry args={[0.018, 0.018, 0.8, 6]} />
        <meshStandardMaterial color={metalColor} metalness={0.4} roughness={0.5} />
      </mesh>
      <mesh position={[-0.88, -0.88, 0]} castShadow>
        <boxGeometry args={[0.16, 0.14, 0.16]} />
        <meshStandardMaterial color={hookColor} roughness={0.6} />
      </mesh>
    </group>
  );
}

function DockDrop({
  startedAt,
  color,
  onDone,
}: {
  startedAt: number;
  color: string;
  onDone: () => void;
}): React.ReactElement {
  const meshRef = useRef<THREE.Mesh | null>(null);
  const doneRef = useRef(false);
  useFrame(() => {
    const mesh = meshRef.current;
    if (mesh === null) return;
    const elapsed = (performance.now() - startedAt) / 1000;
    const state = dockDropState(elapsed);
    mesh.position.y = state.y;
    mesh.scale.setScalar(Math.max(0.001, state.scale));
    mesh.visible = state.visible;
    if (!state.visible && !doneRef.current) {
      doneRef.current = true;
      onDone();
    }
  });
  return (
    <mesh ref={meshRef} position={[-0.58, 2.8, -0.42]} castShadow>
      <boxGeometry args={[0.68, 0.4, 0.58]} />
      <meshStandardMaterial color={color} roughness={0.7} metalness={0.15} />
    </mesh>
  );
}

function MineVisual(
  props: MachineVisualProps & { muted?: boolean },
): React.ReactElement {
  const { def, enabled, status, isDay } = props;
  const muted = props.muted ?? !enabled;
  const dark = status === 'unpowered';
  const ore = def.outputs[0]?.item ?? 'iron_ore';
  const rockColor = toneColor('#3a3028', muted, dark);
  const frameColor = toneColor('#8a7a63', muted, dark);
  const accentColor = toneColor(machineAccentColor('mine'), muted, dark);
  const oreColor = dark ? '#1b2430' : muted ? '#6b7280' : itemColor(ore);
  const posts: [number, number][] = [
    [-0.38, -0.38],
    [0.38, -0.38],
    [-0.38, 0.38],
    [0.38, 0.38],
  ];
  const orePile: [number, number, number, number][] = [
    [0.78, 0.16, 0.52, 0.22],
    [1.0, 0.12, 0.26, 0.17],
    [0.58, 0.12, 0.82, 0.16],
    [0.9, 0.32, 0.52, 0.13],
  ];
  return (
    <group>
      <mesh position={[0, 0.34, 0]} scale={[1.08, 1, 0.94]} castShadow receiveShadow>
        <coneGeometry args={[0.95, 0.72, 10]} />
        <meshStandardMaterial color={rockColor} roughness={0.95} />
      </mesh>
      <group scale={[1, TALL_PART_SCALE, 1]}>
        {posts.map(([x, z], index) => (
          <mesh key={index} position={[x, 1.15, z]} castShadow>
            <boxGeometry args={[0.09, 1.55, 0.09]} />
            <meshStandardMaterial color={frameColor} roughness={0.8} />
          </mesh>
        ))}
        <mesh position={[0, 1.92, 0]} castShadow>
          <boxGeometry args={[0.9, 0.08, 0.12]} />
          <meshStandardMaterial color={accentColor} roughness={0.55} />
        </mesh>
        <mesh position={[0, 1.92, 0]} rotation={[0, Math.PI / 2, 0]} castShadow>
          <boxGeometry args={[0.9, 0.08, 0.12]} />
          <meshStandardMaterial color={accentColor} roughness={0.55} />
        </mesh>
        <group position={[0, 2.08, 0]}>
          <group scale={[1, 1 / TALL_PART_HEIGHT_SCALE, 1]}>
            <mesh castShadow>
              <torusGeometry args={[0.36, 0.075, 8, 18]} />
              <meshStandardMaterial color={accentColor} roughness={0.45} metalness={0.35} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.08, 0.08, 0.2, 10]} />
              <meshStandardMaterial color={frameColor} roughness={0.7} metalness={0.2} />
            </mesh>
          </group>
        </group>
        <MachineWindow position={[0, 1.28, 0.42]} size={[0.34, 0.26, 0.05]} isDay={isDay} dark={dark} />
      </group>
      {orePile.map(([x, y, z, radius], index) => (
        <mesh key={`ore-${index}`} position={[x, y, z]} castShadow>
          <dodecahedronGeometry args={[radius, 0]} />
          <meshStandardMaterial color={oreColor} roughness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

function SmelterVisual({
  enabled,
  status,
  isDay,
  lowDetail = false,
}: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const dark = status === 'unpowered';
  const running = status === 'running';
  const bodyColor = toneColor('#5c3b32', muted, dark);
  const chimneyColor = toneColor('#433b39', muted, dark);
  const accentColor = toneColor(machineAccentColor('smelter'), muted, dark);
  const glowColor = dark ? '#111827' : muted ? '#64748b' : '#fb923c';
  return (
    <group>
      <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.75, 1.1, 1.5]} />
        <meshStandardMaterial color={bodyColor} roughness={0.85} />
      </mesh>
      <mesh position={[0, 1.12, 0]} castShadow>
        <boxGeometry args={[1.8, 0.14, 1.55]} />
        <meshStandardMaterial color={accentColor} roughness={0.55} />
      </mesh>
      <mesh position={[-0.52, 1.17, 0]} castShadow>
        <boxGeometry args={[0.58, 0.16, 1.1]} />
        <meshStandardMaterial color={toneColor('#4a302a', muted, dark)} roughness={0.9} />
      </mesh>
      <group scale={[1, TALL_PART_SCALE, 1]}>
        <mesh position={[0.48, 1.95, -0.32]} castShadow>
          <cylinderGeometry args={[0.25, 0.31, 2.3, 12]} />
          <meshStandardMaterial color={chimneyColor} roughness={0.9} />
        </mesh>
        <mesh position={[0.48, 3.12, -0.32]} castShadow>
          <cylinderGeometry args={[0.33, 0.33, 0.12, 12]} />
          <meshStandardMaterial color={accentColor} roughness={0.55} />
        </mesh>
      </group>
      <mesh position={[-0.18, 0.58, 0.76]}>
        <boxGeometry args={[0.8, 0.48, 0.04]} />
        <meshStandardMaterial
          color={glowColor}
          emissive={glowColor}
          emissiveIntensity={dark ? 0 : muted ? 0.1 : isDay ? 1.7 : 2.4}
          roughness={0.4}
        />
      </mesh>
      <mesh position={[-0.18, 0.86, 0.77]} castShadow>
        <boxGeometry args={[0.98, 0.1, 0.06]} />
        <meshStandardMaterial color={toneColor('#3a2925', muted, dark)} roughness={0.85} />
      </mesh>
      <MachineWindow position={[0.48, 0.58, 0.76]} size={[0.34, 0.28, 0.04]} isDay={isDay} dark={dark} />
      <ChimneySmoke running={running && !dark && !lowDetail} />
    </group>
  );
}

function RefineryVisual({
  enabled,
  status,
  isDay,
}: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const dark = status === 'unpowered';
  const running = status === 'running';
  return (
    <group>
      <RefineryTanks
        running={running && !dark}
        tankColor={toneColor(machineAccentColor('refinery'), muted, dark)}
        pipeColor={toneColor('#8d9aac', muted, dark)}
      />
      <MachineWindow position={[0, 1.02, 0.37]} size={[0.24, 0.24, 0.05]} isDay={isDay} dark={dark} />
    </group>
  );
}

function MillVisual({
  enabled,
  status,
  isDay,
}: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const dark = status === 'unpowered';
  const running = status === 'running';
  const shedColor = toneColor('#4c5664', muted, dark);
  const roofColor = toneColor(machineAccentColor('mill'), muted, dark);
  return (
    <group>
      <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.85, 1.1, 1.5]} />
        <meshStandardMaterial color={shedColor} roughness={0.85} />
      </mesh>
      {[-0.6, 0, 0.6].map((x, index) => (
        <group key={index} position={[x, 1.17, 0]}>
          <mesh rotation={[0, 0, -0.58]} castShadow>
            <boxGeometry args={[0.62, 0.07, 1.52]} />
            <meshStandardMaterial color={roofColor} roughness={0.75} />
          </mesh>
          <mesh position={[0.24, 0.12, 0]} castShadow>
            <boxGeometry args={[0.05, 0.24, 1.5]} />
            <meshStandardMaterial color={roofColor} roughness={0.75} />
          </mesh>
        </group>
      ))}
      <MillGear
        running={running && !dark}
        color={toneColor('#cbd5e1', muted, dark)}
        hubColor={toneColor('#64748b', muted, dark)}
      />
      <MachineWindow position={[-0.45, 0.65, 0.76]} size={[0.34, 0.26, 0.04]} isDay={isDay} dark={dark} />
    </group>
  );
}

function AssemblyVisual({
  enabled,
  status,
  isDay,
}: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const dark = status === 'unpowered';
  const running = status === 'running';
  const hallColor = toneColor('#414d63', muted, dark);
  const roofColor = toneColor('#333d4f', muted, dark);
  const metalColor = toneColor('#cbd5e1', muted, dark);
  const accentColor = toneColor(machineAccentColor('assembly'), muted, dark);
  const stripColor = dark ? '#1b2430' : muted ? '#64748b' : accentColor;
  return (
    <group>
      <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.2, 1.44, 1.8]} />
        <meshStandardMaterial color={hallColor} roughness={0.7} metalness={0.1} />
      </mesh>
      <mesh position={[0, 1.47, 0]} castShadow>
        <boxGeometry args={[2.3, 0.08, 1.9]} />
        <meshStandardMaterial color={roofColor} roughness={0.7} />
      </mesh>
      {[-0.55, 0, 0.55].map((z, index) => (
        <mesh key={`strip-${index}`} position={[0, 1.53, z]}>
          <boxGeometry args={[1.75, 0.04, 0.14]} />
          <meshStandardMaterial
            color={stripColor}
            emissive={dark || muted ? '#000000' : accentColor}
            emissiveIntensity={dark || muted ? 0 : isDay ? 1.5 : 2.3}
          />
        </mesh>
      ))}
      {[-0.62, 0, 0.62].map((x, index) => (
        <MachineWindow
          key={`window-${index}`}
          position={[x, 0.68, 0.91]}
          size={[0.34, 0.28, 0.04]}
          isDay={isDay}
          dark={dark}
        />
      ))}
      <mesh position={[0.72, 1.9, -0.55]} castShadow>
        <cylinderGeometry args={[0.07, 0.08, 0.85, 8]} />
        <meshStandardMaterial color={metalColor} metalness={0.5} roughness={0.4} />
      </mesh>
      <CraneArm
        running={running && !dark}
        metalColor={metalColor}
        hookColor={dark ? '#1b2430' : muted ? '#64748b' : '#f59e0b'}
      />
    </group>
  );
}

function DockVisual({
  enabled,
  status,
  isDay,
  exports = 0,
}: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const dark = status === 'unpowered';
  const platformColor = toneColor('#3f5f63', muted, dark);
  const accentColor = toneColor(machineAccentColor('dock'), muted, dark);
  const containers: { x: number; y: number; z: number; color: number }[] = [
    { x: -0.58, y: 0.42, z: -0.42, color: 0 },
    { x: 0.12, y: 0.42, z: -0.42, color: 1 },
    { x: 0.62, y: 0.42, z: 0.38, color: 2 },
    { x: -0.05, y: 0.42, z: 0.42, color: 4 },
    { x: -0.58, y: 0.82, z: -0.42, color: 3 },
    { x: 0.12, y: 0.82, z: -0.42, color: 1 },
    { x: -0.58, y: 1.22, z: -0.42, color: 2 },
  ];
  const previousExports = useRef<number | null>(null);
  const nextDropId = useRef(0);
  const [drops, setDrops] = useState<{ id: number; startedAt: number; colorIndex: number }[]>(
    [],
  );

  useEffect(() => {
    const previous = previousExports.current;
    previousExports.current = exports;
    if (previous === null || exports <= previous) return;
    const count = Math.min(exports - previous, 4);
    const now = performance.now();
    const added: { id: number; startedAt: number; colorIndex: number }[] = [];
    for (let i = 0; i < count; i++) {
      nextDropId.current += 1;
      added.push({
        id: nextDropId.current,
        startedAt: now,
        colorIndex: nextDropId.current % CONTAINER_COLORS.length,
      });
    }
    setDrops((current) => [...current, ...added].slice(-6));
  }, [exports]);

  function removeDrop(id: number): void {
    setDrops((current) => current.filter((drop) => drop.id !== id));
  }

  return (
    <group>
      <mesh position={[0, 0.11, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.05, 0.22, 1.85]} />
        <meshStandardMaterial color={platformColor} roughness={0.85} />
      </mesh>
      {containers.map((container, index) => (
        <mesh key={index} position={[container.x, container.y, container.z]} castShadow receiveShadow>
          <boxGeometry args={[0.68, 0.4, 0.58]} />
          <meshStandardMaterial
            color={toneColor(CONTAINER_COLORS[container.color]!, muted, dark)}
            roughness={0.7}
            metalness={0.15}
          />
        </mesh>
      ))}
      <mesh position={[0.72, 0.46, -0.48]} castShadow receiveShadow>
        <boxGeometry args={[0.42, 0.48, 0.42]} />
        <meshStandardMaterial
          color={toneColor('#36585c', muted, dark)}
          roughness={0.8}
          metalness={0.1}
        />
      </mesh>
      <mesh position={[0.72, 0.72, -0.48]} castShadow>
        <boxGeometry args={[0.5, 0.08, 0.5]} />
        <meshStandardMaterial color={accentColor} roughness={0.5} />
      </mesh>
      <MachineWindow position={[0.72, 0.5, -0.25]} size={[0.26, 0.22, 0.04]} isDay={isDay} dark={dark} />
      {drops.map((drop) => (
        <DockDrop
          key={drop.id}
          startedAt={drop.startedAt}
          color={toneColor(CONTAINER_COLORS[drop.colorIndex]!, muted, dark)}
          onDone={() => removeDrop(drop.id)}
        />
      ))}
    </group>
  );
}

function BackupMineVisual(props: MachineVisualProps): React.ReactElement {
  return <MineVisual {...props} muted={!props.enabled} />;
}

export const MACHINE_BUILDERS: Record<MachineKind | 'mine_backup', MachineBuilder> = {
  mine: MineVisual,
  smelter: SmelterVisual,
  refinery: RefineryVisual,
  mill: MillVisual,
  assembly: AssemblyVisual,
  dock: DockVisual,
  mine_backup: BackupMineVisual,
};

export function machineBuilderKey(
  def: Pick<MachineDef, 'id' | 'kind'>,
): MachineKind | 'mine_backup' {
  return def.id === 'mine_backup' ? 'mine_backup' : def.kind;
}

export function machineBuilderFor(def: Pick<MachineDef, 'id' | 'kind'>): MachineBuilder {
  return MACHINE_BUILDERS[machineBuilderKey(def)];
}
