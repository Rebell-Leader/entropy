import type { MachineDef, MachineKind } from '../contracts';
import { itemColor } from './scene-utils';

export interface MachineVisualProps {
  def: MachineDef;
  status: string;
  enabled: boolean;
}

export type MachineBuilder = (props: MachineVisualProps) => React.ReactElement;

function mutedColor(color: string, muted: boolean): string {
  return muted ? '#4b5563' : color;
}

function MineVisual(
  props: MachineVisualProps & { muted?: boolean },
): React.ReactElement {
  const { def, enabled } = props;
  const muted = props.muted ?? !enabled;
  const ore = def.outputs[0]?.item ?? 'iron_ore';
  const rockColor = mutedColor('#3a3028', muted);
  const frameColor = mutedColor('#8a7a63', muted);
  const wheelColor = mutedColor('#cbd5e1', muted);
  const oreColor = muted ? '#6b7280' : itemColor(ore);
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
      {posts.map(([x, z], index) => (
        <mesh key={index} position={[x, 1.15, z]} castShadow>
          <boxGeometry args={[0.09, 1.55, 0.09]} />
          <meshStandardMaterial color={frameColor} roughness={0.8} />
        </mesh>
      ))}
      <mesh position={[0, 1.92, 0]} castShadow>
        <boxGeometry args={[0.9, 0.08, 0.12]} />
        <meshStandardMaterial color={frameColor} roughness={0.8} />
      </mesh>
      <mesh position={[0, 1.92, 0]} rotation={[0, Math.PI / 2, 0]} castShadow>
        <boxGeometry args={[0.9, 0.08, 0.12]} />
        <meshStandardMaterial color={frameColor} roughness={0.8} />
      </mesh>
      <mesh position={[0, 2.08, 0]} castShadow>
        <torusGeometry args={[0.36, 0.075, 8, 18]} />
        <meshStandardMaterial color={wheelColor} roughness={0.5} metalness={0.45} />
      </mesh>
      <mesh position={[0, 2.08, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.08, 0.08, 0.2, 10]} />
        <meshStandardMaterial color={frameColor} roughness={0.7} metalness={0.2} />
      </mesh>
      {orePile.map(([x, y, z, radius], index) => (
        <mesh key={`ore-${index}`} position={[x, y, z]} castShadow>
          <dodecahedronGeometry args={[radius, 0]} />
          <meshStandardMaterial color={oreColor} roughness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

function SmelterVisual({ enabled }: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const bodyColor = mutedColor('#5c3b32', muted);
  const chimneyColor = mutedColor('#433b39', muted);
  const glowColor = muted ? '#64748b' : '#fb923c';
  return (
    <group>
      <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.75, 1.1, 1.5]} />
        <meshStandardMaterial color={bodyColor} roughness={0.85} />
      </mesh>
      <mesh position={[-0.52, 1.17, 0]} castShadow>
        <boxGeometry args={[0.58, 0.16, 1.1]} />
        <meshStandardMaterial color={mutedColor('#4a302a', muted)} roughness={0.9} />
      </mesh>
      <mesh position={[0.48, 1.95, -0.32]} castShadow>
        <cylinderGeometry args={[0.25, 0.31, 2.3, 12]} />
        <meshStandardMaterial color={chimneyColor} roughness={0.9} />
      </mesh>
      <mesh position={[0.48, 3.12, -0.32]} castShadow>
        <cylinderGeometry args={[0.33, 0.33, 0.12, 12]} />
        <meshStandardMaterial color={mutedColor('#55443f', muted)} roughness={0.85} />
      </mesh>
      <mesh position={[-0.18, 0.58, 0.76]}>
        <boxGeometry args={[0.8, 0.48, 0.04]} />
        <meshStandardMaterial
          color={glowColor}
          emissive={glowColor}
          emissiveIntensity={muted ? 0.1 : 1.7}
          roughness={0.4}
        />
      </mesh>
      <mesh position={[-0.18, 0.86, 0.77]} castShadow>
        <boxGeometry args={[0.98, 0.1, 0.06]} />
        <meshStandardMaterial color={mutedColor('#3a2925', muted)} roughness={0.85} />
      </mesh>
    </group>
  );
}

function RefineryVisual({ enabled }: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const tankColor = mutedColor('#5b7a94', muted);
  const pipeColor = mutedColor('#9ca3af', muted);
  return (
    <group>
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

function MillVisual({ enabled }: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const shedColor = mutedColor('#58684a', muted);
  const roofColor = mutedColor('#3f4a3a', muted);
  const gearColor = mutedColor('#cbd5e1', muted);
  const teeth = Array.from({ length: 8 }, (_, index) => (index / 8) * Math.PI * 2);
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
      <group position={[0.45, 0.62, 0.78]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.24, 0.24, 0.09, 12]} />
          <meshStandardMaterial color={gearColor} metalness={0.5} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0, 0.01]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.08, 0.08, 0.11, 8]} />
          <meshStandardMaterial color={mutedColor('#64748b', muted)} metalness={0.4} roughness={0.5} />
        </mesh>
        {teeth.map((angle, index) => (
          <mesh
            key={`tooth-${index}`}
            position={[Math.cos(angle) * 0.29, Math.sin(angle) * 0.29, 0]}
            rotation={[0, 0, angle]}
            castShadow
          >
            <boxGeometry args={[0.12, 0.08, 0.08]} />
            <meshStandardMaterial color={gearColor} metalness={0.5} roughness={0.4} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function AssemblyVisual({ enabled }: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const hallColor = mutedColor('#5a4c82', muted);
  const roofColor = mutedColor('#43386a', muted);
  const metalColor = mutedColor('#cbd5e1', muted);
  const stripColor = muted ? '#64748b' : '#7dd3fc';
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
            emissive={muted ? '#000000' : '#38bdf8'}
            emissiveIntensity={muted ? 0 : 1.5}
          />
        </mesh>
      ))}
      <mesh position={[0.72, 1.9, -0.55]} castShadow>
        <cylinderGeometry args={[0.07, 0.08, 0.85, 8]} />
        <meshStandardMaterial color={metalColor} metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0.28, 2.31, -0.55]} rotation={[0, 0, 0.08]} castShadow>
        <boxGeometry args={[1.1, 0.09, 0.11]} />
        <meshStandardMaterial color={metalColor} metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[-0.16, 1.85, -0.55]}>
        <cylinderGeometry args={[0.018, 0.018, 0.8, 6]} />
        <meshStandardMaterial color={mutedColor('#94a3b8', muted)} metalness={0.4} roughness={0.5} />
      </mesh>
      <mesh position={[-0.16, 1.43, -0.55]} castShadow>
        <boxGeometry args={[0.16, 0.14, 0.16]} />
        <meshStandardMaterial color={muted ? '#64748b' : '#f59e0b'} roughness={0.6} />
      </mesh>
    </group>
  );
}

function DockVisual({ enabled }: MachineVisualProps): React.ReactElement {
  const muted = !enabled;
  const platformColor = mutedColor('#3f5f63', muted);
  const colors = ['#f97316', '#38bdf8', '#a78bfa', '#34d399', '#fbbf24'];
  const containers: { x: number; y: number; z: number; color: number }[] = [
    { x: -0.58, y: 0.42, z: -0.42, color: 0 },
    { x: 0.12, y: 0.42, z: -0.42, color: 1 },
    { x: 0.62, y: 0.42, z: 0.38, color: 2 },
    { x: -0.05, y: 0.42, z: 0.42, color: 4 },
    { x: -0.58, y: 0.82, z: -0.42, color: 3 },
    { x: 0.12, y: 0.82, z: -0.42, color: 1 },
    { x: -0.58, y: 1.22, z: -0.42, color: 2 },
  ];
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
            color={muted ? '#6b7280' : colors[container.color]!}
            roughness={0.7}
            metalness={0.15}
          />
        </mesh>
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
