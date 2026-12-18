import { memo, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Scenario } from '../contracts';
import { getClientScenario, getSimInterpolation, getSimState } from './sim-client';
import {
  cargoColor,
  gridToWorld,
  interpolatedUnitPosition,
  machineStatusColor,
} from './scene-utils';
import { useUiStore } from './store';

const MAX_HAULERS = 128;

interface BridgeSpec {
  id: string;
  x: number;
  z: number;
  length: number;
  rotation: number;
}

function bridgeSpecs(scenario: Scenario): BridgeSpec[] {
  const specs: BridgeSpec[] = [];
  for (const crossing of scenario.crossings) {
    const edgeId = crossing.edges[0];
    if (edgeId === undefined) continue;
    const edge = scenario.edges.find((candidate) => candidate.id === edgeId);
    if (edge === undefined) continue;
    const from = scenario.nodes.find((candidate) => candidate.id === edge.from);
    const to = scenario.nodes.find((candidate) => candidate.id === edge.to);
    if (from === undefined || to === undefined) continue;
    const [ax, az] = gridToWorld(scenario, from.x, from.y);
    const [bx, bz] = gridToWorld(scenario, to.x, to.y);
    const dx = bx - ax;
    const dz = bz - az;
    specs.push({
      id: crossing.id,
      x: (ax + bx) / 2,
      z: (az + bz) / 2,
      length: Math.hypot(dx, dz) + 0.4,
      rotation: -Math.atan2(dz, dx),
    });
  }
  return specs;
}

export function FactoryScene(): React.ReactElement {
  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ position: [0, 23, 19], fov: 45, near: 0.1, far: 120 }}
      onCreated={({ camera }) => {
        camera.lookAt(0, 0, 0);
      }}
    >
      <color attach="background" args={['#08121c']} />
      <fog attach="fog" args={['#08121c', 38, 80]} />
      <ambientLight intensity={1.1} />
      <directionalLight position={[12, 22, 8]} intensity={2.1} />
      <directionalLight position={[-14, 10, -10]} intensity={0.5} color="#7dd3fc" />
      <SceneContent />
    </Canvas>
  );
}

function SceneContent(): React.ReactElement {
  useUiStore((state) => state.tick);
  const selectedEntity = useUiStore((state) => state.selectedEntity);
  const selectEntity = useUiStore((state) => state.selectEntity);
  const scenario = getClientScenario();
  const state = getSimState();
  const bridges = useMemo(() => bridgeSpecs(scenario), [scenario]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]} receiveShadow>
        <planeGeometry args={[scenario.grid.w, scenario.grid.h]} />
        <meshStandardMaterial color="#0d2a20" roughness={0.95} />
      </mesh>

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        <planeGeometry args={[2, scenario.grid.h]} />
        <meshStandardMaterial
          color="#12456b"
          roughness={0.25}
          metalness={0.25}
          emissive="#08243a"
          emissiveIntensity={0.5}
        />
      </mesh>

      {bridges.map((bridge) => {
        const crossingIndex = scenario.crossings.findIndex((c) => c.id === bridge.id);
        const open = state === null || state.crossingOpen[crossingIndex] !== false;
        const selected =
          selectedEntity.kind === 'crossing' && selectedEntity.id === bridge.id;
        return (
          <group
            key={bridge.id}
            position={[bridge.x, 0.12, bridge.z]}
            rotation={[0, bridge.rotation, 0]}
          >
            <mesh
              onClick={(event) => {
                event.stopPropagation();
                selectEntity({ kind: 'crossing', id: bridge.id });
              }}
            >
              <boxGeometry args={[bridge.length, 0.12, 0.62]} />
              <meshStandardMaterial
                color={open ? '#94a3b8' : '#ef4444'}
                emissive={open ? '#000000' : '#7f1d1d'}
                emissiveIntensity={open ? 0 : 0.8}
                roughness={0.7}
              />
            </mesh>
            {selected ? (
              <mesh position={[0, 0.1, 0]}>
                <boxGeometry args={[bridge.length + 0.18, 0.16, 0.74]} />
                <meshBasicMaterial color="#fbbf24" wireframe />
              </mesh>
            ) : null}
          </group>
        );
      })}

      {scenario.machines.map((def, index) => {
        const node = scenario.nodes.find((candidate) => candidate.id === def.node);
        if (node === undefined) return null;
        const [x, z] = gridToWorld(scenario, node.x, node.y);
        const machine = state?.machines[index];
        const status = machine?.status ?? (def.startsEnabled ? 'starved' : 'disabled');
        const color = machineStatusColor(status);
        const height = def.kind === 'dock' ? 0.5 : def.kind === 'assembly' ? 0.95 : 0.72;
        const powered = status === 'running';
        const selected =
          selectedEntity.kind === 'machine' && selectedEntity.id === def.id;
        return (
          <group key={def.id} position={[x, 0, z]}>
            <mesh
              position={[0, height / 2, 0]}
              onClick={(event) => {
                event.stopPropagation();
                selectEntity({ kind: 'machine', id: def.id });
              }}
            >
              <boxGeometry args={[0.92, height, 0.92]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={powered ? 0.35 : 0.05}
                roughness={0.55}
                metalness={0.15}
              />
            </mesh>
            {selected ? (
              <mesh position={[0, height + 0.12, 0]}>
                <boxGeometry args={[1.08, 0.08, 1.08]} />
                <meshBasicMaterial color="#fbbf24" />
              </mesh>
            ) : null}
          </group>
        );
      })}

      <Haulers />
    </group>
  );
}

const Haulers = memo(function Haulers(): React.ReactElement {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);

  useFrame(() => {
    const mesh = meshRef.current;
    if (mesh === null) return;
    const scenario = getClientScenario();
    const { previous, latest, alpha } = getSimInterpolation();
    if (latest === null) {
      mesh.count = 0;
      return;
    }
    const count = Math.min(latest.units.length, MAX_HAULERS);
    mesh.count = count;
    for (let i = 0; i < count; i++) {
      const unit = latest.units[i]!;
      const position = interpolatedUnitPosition(scenario, previous, latest, unit, alpha);
      dummy.position.set(position.x, 0.24, position.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(cargoColor(unit.cargo?.item ?? null));
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, MAX_HAULERS]} frustumCulled={false}>
      <boxGeometry args={[0.34, 0.24, 0.44]} />
      <meshStandardMaterial vertexColors roughness={0.45} metalness={0.15} />
    </instancedMesh>
  );
});
