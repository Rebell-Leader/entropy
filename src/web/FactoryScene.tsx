import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { Scenario } from '../contracts';
import {
  MACHINE_HEIGHT_SCALE,
  MACHINE_LABEL_Y,
  RIVER_CENTER_X,
  RIVER_END_X,
  RIVER_START_X,
  RIVER_WIDTH,
  ROAD_DASH_LENGTH,
  SCENE_LIGHT_POSITION,
  SCENE_LIGHT_TARGET,
  BATTERY_BAR_COUNT,
  BELT_LUMP_COUNT,
  POWER_SCENERY_X,
  POWER_SCENERY_Z,
  SCENE_SHADOW_EXTENT,
  SCENE_SHADOW_MAP_SIZE,
  bankSpecs,
  batteryLitBars,
  beltLumpPhase,
  bridgeLabelPosition,
  cargoColor,
  crossingDisplayName,
  gridToWorld,
  interpolatedUnitPosition,
  itemColor,
  junctionSpecs,
  localToWorldXZ,
  machineDisplayName,
  machineLabelPosition,
  machineStatusColor,
  machineStatusWord,
  nightDimmedIntensity,
  projectWorldToCanvasAtZoom,
  roadDashOffsets,
  sceneCameraPosition,
  sceneCameraZoom,
  unitHeading,
} from './scene-utils';
import { machineBuilderFor } from './machine-builders';
import { getClientScenario, getSimInterpolation, getSimState } from './sim-client';
import { useUiStore } from './store';

const MAX_HAULERS = 128;
const MAP_CENTER: [number, number, number] = [16, 0, 12];

function nodeWorld(scenario: Scenario, nodeId: string): [number, number] | null {
  const node = scenario.nodes.find((candidate) => candidate.id === nodeId);
  if (node === undefined) return null;
  return gridToWorld(scenario, node.x, node.y);
}

function linkTransform(
  scenario: Scenario,
  fromId: string,
  toId: string,
): { x: number; z: number; length: number; rotation: number } | null {
  const from = nodeWorld(scenario, fromId);
  const to = nodeWorld(scenario, toId);
  if (from === null || to === null) return null;
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  return {
    x: (from[0] + to[0]) / 2,
    z: (from[1] + to[1]) / 2,
    length: Math.hypot(dx, dz),
    rotation: -Math.atan2(dz, dx),
  };
}

interface BridgeSpec {
  id: string;
  from: [number, number];
  to: [number, number];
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
    const from = nodeWorld(scenario, edge.from);
    const to = nodeWorld(scenario, edge.to);
    const transform = linkTransform(scenario, edge.from, edge.to);
    if (from === null || to === null || transform === null) continue;
    specs.push({
      id: crossing.id,
      from,
      to,
      x: transform.x,
      z: transform.z,
      length: transform.length + 0.4,
      rotation: transform.rotation,
    });
  }
  return specs;
}

interface RoadSpec {
  key: string;
  x: number;
  z: number;
  length: number;
  rotation: number;
}

function roadSpecs(scenario: Scenario): RoadSpec[] {
  const specs: RoadSpec[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < scenario.edges.length; i++) {
    const edge = scenario.edges[i]!;
    const key = [edge.from, edge.to].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const transform = linkTransform(scenario, edge.from, edge.to);
    if (transform === null) continue;
    specs.push({ key, ...transform });
  }
  return specs;
}

function CameraRig(): null {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  useEffect(() => {
    const orthographic = camera as THREE.OrthographicCamera;
    orthographic.left = -size.width / 2;
    orthographic.right = size.width / 2;
    orthographic.top = size.height / 2;
    orthographic.bottom = -size.height / 2;
    const [x, y, z] = sceneCameraPosition();
    orthographic.position.set(x, y, z);
    orthographic.up.set(0, 1, 0);
    orthographic.lookAt(MAP_CENTER[0], MAP_CENTER[1], MAP_CENTER[2]);
    orthographic.zoom = sceneCameraZoom(size.width, size.height);
    orthographic.near = 0.1;
    orthographic.far = 300;
    orthographic.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

function CameraZoomReporter({ onZoom }: { onZoom: (zoom: number) => void }): null {
  const camera = useThree((state) => state.camera);
  const lastZoom = useRef(-1);
  useFrame(() => {
    const ortho = camera as THREE.OrthographicCamera;
    if (Math.abs(ortho.zoom - lastZoom.current) > 0.001) {
      lastZoom.current = ortho.zoom;
      onZoom(ortho.zoom);
    }
  });
  return null;
}

export function FactoryScene(): React.ReactElement {
  const [cameraX, cameraY, cameraZ] = sceneCameraPosition();
  const lowDetail = useUiStore((state) => state.lowDetail);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [cameraZoom, setCameraZoom] = useState(0);

  useEffect(() => {
    const element = wrapRef.current;
    if (element === null) return;
    const update = (): void => {
      const rect = element.getBoundingClientRect();
      setCanvasSize({
        width: Math.max(0, Math.round(rect.width)),
        height: Math.max(0, Math.round(rect.height)),
      });
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(element);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const effectiveZoom =
    cameraZoom > 0
      ? cameraZoom
      : sceneCameraZoom(
          Math.max(1, canvasSize.width),
          Math.max(1, canvasSize.height),
        );

  return (
    <div className="scene-wrap" ref={wrapRef}>
      <Canvas
        orthographic
        shadows={lowDetail ? false : 'percentage'}
        dpr={lowDetail ? 1 : [1, 1.5]}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
        }}
        camera={{ position: [cameraX, cameraY, cameraZ], zoom: 18, near: 0.1, far: 300 }}
        onCreated={({ camera, gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
          gl.shadowMap.enabled = !lowDetail;
          camera.lookAt(MAP_CENTER[0], MAP_CENTER[1], MAP_CENTER[2]);
        }}
      >
        <color attach="background" args={['#14181d']} />
        <CameraRig />
        <CameraZoomReporter onZoom={setCameraZoom} />
        <OrbitControls
          makeDefault
          target={MAP_CENTER}
          enableRotate={false}
          enablePan={false}
          enableZoom
          minZoom={4}
          maxZoom={160}
        />
        <SceneContent />
      </Canvas>
      <SceneOverlay
        canvasWidth={canvasSize.width}
        canvasHeight={canvasSize.height}
        zoom={effectiveZoom}
      />
    </div>
  );
}

function GridLines({ scenario }: { scenario: Scenario }): React.ReactElement {
  const geometry = useMemo(() => {
    const points: number[] = [];
    for (let x = 0; x <= scenario.grid.w; x++) {
      if (x > RIVER_START_X && x < RIVER_END_X) continue;
      points.push(x, 0, 0, x, 0, scenario.grid.h);
    }
    for (let z = 0; z <= scenario.grid.h; z++) {
      points.push(0, 0, z, RIVER_START_X, 0, z);
      points.push(RIVER_END_X, 0, z, scenario.grid.w, 0, z);
    }
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return buffer;
  }, [scenario]);
  return (
    <lineSegments geometry={geometry} position={[0, 0.004, 0]}>
      <lineBasicMaterial color="#2b323a" transparent opacity={0.35} />
    </lineSegments>
  );
}

const RIVER_BAND_COUNT = 7;

function River({ scenario }: { scenario: Scenario }): React.ReactElement {
  const bandsRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    const mesh = bandsRef.current;
    if (mesh === null) return;
    const time = state.clock.elapsedTime;
    for (let i = 0; i < RIVER_BAND_COUNT; i++) {
      const speed = 0.32 + (i % 3) * 0.07;
      const z = (i * (scenario.grid.h / RIVER_BAND_COUNT) + time * speed) % scenario.grid.h;
      dummy.position.set(RIVER_CENTER_X + (i % 2 === 0 ? -0.14 : 0.16), -0.245, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[RIVER_CENTER_X, -0.34, scenario.grid.h / 2]}
        receiveShadow
      >
        <planeGeometry args={[RIVER_WIDTH + 0.12, scenario.grid.h]} />
        <meshStandardMaterial color="#081f36" roughness={0.45} metalness={0.1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[RIVER_CENTER_X, -0.27, scenario.grid.h / 2]}>
        <planeGeometry args={[RIVER_WIDTH, scenario.grid.h]} />
        <meshStandardMaterial
          color="#123b63"
          roughness={0.22}
          metalness={0.25}
          transparent
          opacity={0.88}
          emissive="#0b2a4a"
          emissiveIntensity={0.4}
        />
      </mesh>
      <instancedMesh ref={bandsRef} args={[undefined, undefined, RIVER_BAND_COUNT]} frustumCulled={false}>
        <boxGeometry args={[0.52, 0.012, 0.22]} />
        <meshBasicMaterial color="#7dd3fc" transparent opacity={0.34} />
      </instancedMesh>
    </group>
  );
}

function Ground({ scenario }: { scenario: Scenario }): React.ReactElement {
  const banks = useMemo(() => bankSpecs(scenario), [scenario]);
  const junctions = useMemo(() => junctionSpecs(scenario), [scenario]);
  return (
    <>
      <River scenario={scenario} />
      {banks.map((bank) => (
        <RoundedBox
          key={bank.id}
          args={[bank.width, bank.height, bank.depth]}
          radius={0.12}
          smoothness={2}
          position={[bank.x, -bank.height / 2, bank.z]}
          receiveShadow
          castShadow
        >
          <meshStandardMaterial
            color={bank.id === 'west' ? '#39424d' : '#37414b'}
            roughness={0.9}
            metalness={0.04}
          />
        </RoundedBox>
      ))}
      <GridLines scenario={scenario} />
      {junctions.map((junction) => (
        <mesh key={junction.id} position={[junction.x, 0.022, junction.z]} receiveShadow>
          <cylinderGeometry args={[0.42, 0.42, 0.044, 24]} />
          <meshStandardMaterial color="#4b5765" roughness={0.85} metalness={0.08} />
        </mesh>
      ))}
    </>
  );
}

function BeltLumps({ scenario }: { scenario: Scenario }): React.ReactElement {
  const tick = useUiStore((state) => state.tick);
  return (
    <>
      {scenario.belts.map((belt, beltIndex) => {
        const from = nodeWorld(scenario, belt.from);
        const to = nodeWorld(scenario, belt.to);
        if (from === null || to === null) return null;
        const color = itemColor(belt.item);
        return (
          <group key={`belt-lumps-${beltIndex}`}>
            {Array.from({ length: BELT_LUMP_COUNT }, (_, index) => {
              const phase = beltLumpPhase(tick, belt.intervalTicks, index);
              const x = from[0] + (to[0] - from[0]) * phase;
              const z = from[1] + (to[1] - from[1]) * phase;
              return (
                <mesh key={index} position={[x, 0.17, z]} castShadow>
                  <dodecahedronGeometry args={[0.14, 0]} />
                  <meshStandardMaterial color={color} roughness={0.85} />
                </mesh>
              );
            })}
          </group>
        );
      })}
    </>
  );
}

function PowerScenery({
  isDay,
  batteryPct,
}: {
  isDay: boolean;
  batteryPct: number;
}): React.ReactElement {
  const litBars = batteryLitBars(batteryPct);
  const panelColor = isDay ? '#1e3a5f' : '#080d15';
  const panelEmissive = isDay ? '#0b1e33' : '#000000';
  return (
    <group position={[POWER_SCENERY_X, 0, POWER_SCENERY_Z]}>
      <group position={[-1.15, 0, 0]}>
        {[-0.52, 0.52].map((x, index) => (
          <group key={`panel-${index}`} position={[x, 0, 0]}>
            <mesh position={[0, 0.8, 0]} rotation={[-0.55, 0, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.94, 0.05, 1.35]} />
              <meshStandardMaterial
                color={panelColor}
                emissive={panelEmissive}
                emissiveIntensity={isDay ? 0.35 : 0}
                roughness={0.3}
                metalness={0.6}
              />
            </mesh>
            <mesh position={[0, 0.4, 0]} castShadow>
              <boxGeometry args={[0.12, 0.75, 0.12]} />
              <meshStandardMaterial color="#64748b" roughness={0.7} metalness={0.35} />
            </mesh>
          </group>
        ))}
      </group>
      <group position={[1.15, 0, 0]}>
        <mesh position={[0, 0.7, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.3, 1.4, 1.0]} />
          <meshStandardMaterial
            color={isDay ? '#334155' : '#1e293b'}
            roughness={0.8}
            metalness={0.2}
          />
        </mesh>
        {Array.from({ length: BATTERY_BAR_COUNT }, (_, index) => {
          const lit = index < litBars;
          const x = -0.49 + index * 0.14;
          return (
            <mesh key={`bar-${index}`} position={[x, 0.72, 0.52]}>
              <boxGeometry args={[0.09, 0.72, 0.04]} />
              <meshStandardMaterial
                color={lit ? '#38bdf8' : '#1e293b'}
                emissive={lit ? '#0ea5e9' : '#000000'}
                emissiveIntensity={lit ? (isDay ? 0.8 : 1.6) : 0}
                roughness={0.4}
              />
            </mesh>
          );
        })}
      </group>
    </group>
  );
}

function Roads({ scenario }: { scenario: Scenario }): React.ReactElement {
  const roads = useMemo(() => roadSpecs(scenario), [scenario]);
  const dashTransforms = useMemo(() => {
    const transforms: { x: number; y: number; z: number; rotation: number }[] = [];
    for (let i = 0; i < roads.length; i++) {
      const road = roads[i]!;
      const cos = Math.cos(road.rotation);
      const sin = Math.sin(road.rotation);
      const offsets = roadDashOffsets(road.length);
      for (let j = 0; j < offsets.length; j++) {
        const localX = offsets[j]!;
        transforms.push({
          x: road.x + localX * cos,
          y: 0.047,
          z: road.z - localX * sin,
          rotation: road.rotation,
        });
      }
    }
    return transforms;
  }, [roads]);
  const dashRef = useRef<THREE.InstancedMesh | null>(null);
  useEffect(() => {
    const mesh = dashRef.current;
    if (mesh === null) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < dashTransforms.length; i++) {
      const dash = dashTransforms[i]!;
      dummy.position.set(dash.x, dash.y, dash.z);
      dummy.rotation.set(0, dash.rotation, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.count = dashTransforms.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [dashTransforms]);
  return (
    <>
      {roads.map((road) => (
        <mesh
          key={road.key}
          position={[road.x, 0.02, road.z]}
          rotation={[0, road.rotation, 0]}
          receiveShadow
          castShadow
        >
          <boxGeometry args={[road.length, 0.04, 0.52]} />
          <meshStandardMaterial color="#566170" roughness={0.9} />
        </mesh>
      ))}
      <instancedMesh
        ref={dashRef}
        args={[undefined, undefined, Math.max(1, dashTransforms.length)]}
        frustumCulled={false}
      >
        <boxGeometry args={[ROAD_DASH_LENGTH, 0.012, 0.07]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.8} />
      </instancedMesh>
    </>
  );
}

function MachineStatusLamp({
  status,
  disabled,
  isDay,
}: {
  status: string;
  disabled: boolean;
  isDay: boolean;
}): React.ReactElement {
  const color = machineStatusColor(status);
  const baseIntensity = status === 'running' ? 0.9 : status === 'unpowered' ? 0 : 0.55;
  const intensity = isDay ? baseIntensity : baseIntensity * 1.8;
  return (
    <group position={[1.15, 0, -1.05]}>
      <mesh position={[0, 1.5, 0]} castShadow>
        <cylinderGeometry args={[0.035, 0.05, 3.0, 8]} />
        <meshStandardMaterial
          color="#8d9aac"
          roughness={0.6}
          metalness={0.4}
          transparent={disabled}
          opacity={disabled ? 0.5 : 1}
        />
      </mesh>
      <mesh position={[0, 3.12, 0]}>
        <sphereGeometry args={[0.14, 12, 12]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={intensity}
          transparent={disabled}
          opacity={disabled ? 0.4 : 1}
        />
      </mesh>
    </group>
  );
}

function ClosedBridgeLight(): React.ReactElement {
  const materialRef = useRef<THREE.MeshStandardMaterial | null>(null);
  useFrame((state) => {
    const material = materialRef.current;
    if (material === null) return;
    const pulse = 0.55 + 0.45 * Math.sin(state.clock.elapsedTime * 4.5);
    material.emissiveIntensity = 0.8 + pulse * 1.4;
  });
  return (
    <mesh position={[0, 0.48, 0]}>
      <sphereGeometry args={[0.12, 12, 12]} />
      <meshStandardMaterial
        ref={materialRef}
        color="#ef4444"
        emissive="#ef4444"
        emissiveIntensity={1.2}
      />
    </mesh>
  );
}

function SceneLighting({
  isDay,
  lowDetail,
}: {
  isDay: boolean;
  lowDetail: boolean;
}): React.ReactElement {
  const light = useRef<THREE.DirectionalLight | null>(null);
  const scene = useThree((state) => state.scene);

  useEffect(() => {
    const current = light.current;
    if (current === null) return;
    current.target.position.set(
      SCENE_LIGHT_TARGET[0],
      SCENE_LIGHT_TARGET[1],
      SCENE_LIGHT_TARGET[2],
    );
    scene.add(current.target);
    return () => {
      scene.remove(current.target);
    };
  }, [scene]);

  return (
    <>
      <hemisphereLight
        args={[
          isDay ? '#e8f1ff' : '#243244',
          isDay ? '#3b4552' : '#14181d',
          nightDimmedIntensity(1.5, isDay),
        ]}
      />
      <directionalLight
        ref={light}
        position={SCENE_LIGHT_POSITION}
        intensity={nightDimmedIntensity(2.6, isDay)}
        color={isDay ? '#fff7ed' : '#93c5fd'}
        castShadow={!lowDetail}
        shadow-mapSize-width={SCENE_SHADOW_MAP_SIZE}
        shadow-mapSize-height={SCENE_SHADOW_MAP_SIZE}
        shadow-camera-left={-SCENE_SHADOW_EXTENT}
        shadow-camera-right={SCENE_SHADOW_EXTENT}
        shadow-camera-top={SCENE_SHADOW_EXTENT}
        shadow-camera-bottom={-SCENE_SHADOW_EXTENT}
        shadow-camera-near={1}
        shadow-camera-far={120}
        shadow-bias={-0.0005}
        shadow-normalBias={0.04}
        shadow-radius={4}
      />
    </>
  );
}

let burstSequence = 0;

function SceneOverlay({
  canvasWidth,
  canvasHeight,
  zoom,
}: {
  canvasWidth: number;
  canvasHeight: number;
  zoom: number;
}): React.ReactElement {
  const tick = useUiStore((state) => state.tick);
  const scenario = getClientScenario();
  const state = getSimState();
  const [bursts, setBursts] = useState<{ id: number; amount: number; x: number; y: number }[]>(
    [],
  );
  const previousExports = useRef<number | null>(null);

  useEffect(() => {
    const current = getSimState();
    if (current === null) return;
    const previous = previousExports.current;
    previousExports.current = current.exports;
    if (previous === null || current.exports <= previous) return;
    const dock = nodeWorld(scenario, 'dock');
    if (dock === null || canvasWidth <= 0 || canvasHeight <= 0) return;
    const screen = projectWorldToCanvasAtZoom(
      dock[0],
      2.5,
      dock[1],
      canvasWidth,
      canvasHeight,
      zoom,
    );
    const id = ++burstSequence;
    const amount = current.exports - previous;
    setBursts((currentBursts) => [
      ...currentBursts.slice(-5),
      { id, amount, x: screen.x, y: screen.y },
    ]);
    setTimeout(() => {
      setBursts((currentBursts) => currentBursts.filter((entry) => entry.id !== id));
    }, 900);
  }, [tick, canvasWidth, canvasHeight, zoom, scenario]);

  if (canvasWidth <= 0 || canvasHeight <= 0) return <div className="scene-overlay" />;

  const project = (x: number, y: number, z: number): { x: number; y: number } =>
    projectWorldToCanvasAtZoom(x, y, z, canvasWidth, canvasHeight, zoom);

  return (
    <div className="scene-overlay">
      {scenario.machines.map((def, index) => {
        const position = machineLabelPosition(scenario, def.id);
        if (position === null) return null;
        const screen = project(position[0], MACHINE_LABEL_Y, position[1]);
        const machine = state?.machines[index];
        const status = machine?.status ?? (def.startsEnabled ? 'starved' : 'disabled');
        const statusWord = machineStatusWord(status);
        return (
          <div
            key={def.id}
            className={`scene-label machine-label status-${status}`}
            data-machine-id={def.id}
            style={{ left: screen.x, top: screen.y }}
          >
            <span
              className="status-dot"
              style={{ backgroundColor: machineStatusColor(status) }}
              aria-hidden="true"
            />
            <strong>{machineDisplayName(def.id)}</strong>
            {statusWord !== null ? <span className="status-word">{statusWord}</span> : null}
          </div>
        );
      })}
      {scenario.crossings.map((crossing, index) => {
        const open = state === null || state.crossingOpen[index] !== false;
        if (open) return null;
        const effect = state?.effects.find(
          (entry) => entry.kind === 'close_crossing' && entry.target === crossing.id,
        );
        const secondsLeft =
          effect === undefined || state === null
            ? 0
            : Math.max(0, Math.ceil((effect.untilTick - state.tick) / 10));
        const position = bridgeLabelPosition(scenario, crossing.id);
        if (position === null) return null;
        const screen = project(position[0], 1.05, position[1]);
        return (
          <div
            key={`bridge-${crossing.id}`}
            className="scene-label bridge-label bridge-closed"
            style={{ left: screen.x, top: screen.y }}
          >
            <strong>{crossingDisplayName(crossing.id)}</strong>
            <span className="bridge-seconds">{secondsLeft}s left</span>
          </div>
        );
      })}
      {bursts.map((burst) => (
        <div
          key={burst.id}
          className="export-burst"
          style={{ left: burst.x, top: burst.y }}
        >
          +{burst.amount}
        </div>
      ))}
    </div>
  );
}

function SceneContent(): React.ReactElement {
  const tick = useUiStore((state) => state.tick);
  const selectedEntity = useUiStore((state) => state.selectedEntity);
  const selectEntity = useUiStore((state) => state.selectEntity);
  const lowDetail = useUiStore((state) => state.lowDetail);
  const gl = useThree((three) => three.gl);
  const scenario = getClientScenario();
  const state = getSimState();
  useEffect(() => {
    gl.shadowMap.enabled = !lowDetail;
    gl.shadowMap.needsUpdate = true;
  }, [gl, lowDetail]);
  const isDay = state === null ? true : tick % scenario.day.lengthTicks < scenario.day.lightTicks;
  const batteryPct =
    state === null || scenario.power.batteryCap <= 0
      ? 100
      : Math.min(100, Math.max(0, Math.floor((state.battery * 100) / scenario.power.batteryCap)));
  const bridges = useMemo(() => bridgeSpecs(scenario), [scenario]);

  return (
    <group>
      <SceneLighting isDay={isDay} lowDetail={lowDetail} />
      <Ground scenario={scenario} />
      <PowerScenery isDay={isDay} batteryPct={batteryPct} />
      <Roads scenario={scenario} />

      {scenario.belts.map((belt, index) => {
        const transform = linkTransform(scenario, belt.from, belt.to);
        if (transform === null) return null;
        return (
          <mesh
            key={`belt-${index}`}
            position={[transform.x, 0.07, transform.z]}
            rotation={[0, transform.rotation, 0]}
          >
            <boxGeometry args={[transform.length, 0.05, 0.35]} />
            <meshStandardMaterial color="#f97316" emissive="#7c2d12" emissiveIntensity={0.3} />
          </mesh>
        );
      })}
      <BeltLumps scenario={scenario} />

      {bridges.map((bridge) => {
        const crossingIndex = scenario.crossings.findIndex((c) => c.id === bridge.id);
        const open = state === null || state.crossingOpen[crossingIndex] !== false;
        const selected =
          selectedEntity.kind === 'crossing' && selectedEntity.id === bridge.id;
        return (
          <group
            key={bridge.id}
            position={[bridge.x, 0.1, bridge.z]}
            rotation={[0, bridge.rotation, 0]}
          >
            {[-0.42, 0.42].map((x) => (
              <mesh key={`pier-${x}`} position={[x, -0.28, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.28, 0.56, 0.86]} />
                <meshStandardMaterial color="#4a5562" roughness={0.9} />
              </mesh>
            ))}
            <mesh
              castShadow
              receiveShadow
              onClick={(event) => {
                event.stopPropagation();
                selectEntity({ kind: 'crossing', id: bridge.id });
              }}
            >
              <boxGeometry args={[bridge.length, 0.1, 0.78]} />
              <meshStandardMaterial
                color={open ? '#9aa3ad' : '#ef4444'}
                emissive={open ? '#000000' : '#7f1d1d'}
                emissiveIntensity={open ? 0 : 0.7}
                roughness={0.65}
              />
            </mesh>
            {[-0.35, 0.35].map((z) => (
              <mesh key={`rail-${z}`} position={[0, 0.14, z]} castShadow>
                <boxGeometry args={[bridge.length, 0.14, 0.07]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.5} metalness={0.4} />
              </mesh>
            ))}
            {!open ? (
              <>
                {[-bridge.length / 2 + 0.3, bridge.length / 2 - 0.3].map((x) => (
                  <mesh key={`arm-${x}`} position={[x, 0.17, 0]} castShadow>
                    <boxGeometry args={[0.12, 0.12, 0.86]} />
                    <meshStandardMaterial color="#dc2626" roughness={0.6} />
                  </mesh>
                ))}
                <ClosedBridgeLight />
              </>
            ) : null}
            {selected ? (
              <mesh position={[0, 0.12, 0]}>
                <boxGeometry args={[bridge.length + 0.2, 0.14, 0.9]} />
                <meshBasicMaterial color="#fbbf24" wireframe />
              </mesh>
            ) : null}
          </group>
        );
      })}

      {scenario.machines.map((def, index) => {
        const position = nodeWorld(scenario, def.node);
        if (position === null) return null;
        const [x, z] = position;
        const machine = state?.machines[index];
        const status = machine?.status ?? (def.startsEnabled ? 'starved' : 'disabled');
        const disabled = status === 'disabled';
        const selected =
          selectedEntity.kind === 'machine' && selectedEntity.id === def.id;
        const inputs =
          machine?.in ?? def.inputs.map((entry) => ({ item: entry.item, stock: 0, reserved: 0 }));
        const outputs =
          machine?.out ?? def.outputs.map((entry) => ({ item: entry.item, stock: 0, reserved: 0 }));
        const Builder = machineBuilderFor(def);
        return (
          <group key={def.id} position={[x, 0, z]}>
            <group
              scale={[1, MACHINE_HEIGHT_SCALE, 1]}
              onClick={(event) => {
                event.stopPropagation();
                selectEntity({ kind: 'machine', id: def.id });
              }}
            >
              <Builder
                def={def}
                status={status}
                enabled={!disabled}
                isDay={isDay}
                lowDetail={lowDetail}
                exports={state?.exports ?? 0}
              />
            </group>
            <MachineStatusLamp status={status} disabled={disabled} isDay={isDay} />
            {inputs.map((buffer, bufferIndex) => {
              const ratio = Math.min(1, buffer.stock / Math.max(1, def.bufferCap));
              const height = Math.max(0.01, ratio * 1.4);
              const offset = (bufferIndex - (inputs.length - 1) / 2) * 0.32;
              return (
                <group key={`in-${buffer.item}-${bufferIndex}`} position={[-1.35, 0, offset]}>
                  <mesh position={[0, 0.8, 0]}>
                    <boxGeometry args={[0.18, 1.4, 0.22]} />
                    <meshStandardMaterial color="#1e293b" transparent opacity={0.75} />
                  </mesh>
                  <mesh position={[0, 0.1 + height / 2, 0]}>
                    <boxGeometry args={[0.2, height, 0.24]} />
                    <meshStandardMaterial color={itemColor(buffer.item)} />
                  </mesh>
                </group>
              );
            })}
            {outputs.map((buffer, bufferIndex) => {
              const ratio = Math.min(1, buffer.stock / Math.max(1, def.bufferCap));
              const height = Math.max(0.01, ratio * 1.4);
              const offset = (bufferIndex - (outputs.length - 1) / 2) * 0.32;
              return (
                <group key={`out-${buffer.item}-${bufferIndex}`} position={[1.35, 0, offset]}>
                  <mesh position={[0, 0.8, 0]}>
                    <boxGeometry args={[0.18, 1.4, 0.22]} />
                    <meshStandardMaterial color="#1e293b" transparent opacity={0.75} />
                  </mesh>
                  <mesh position={[0, 0.1 + height / 2, 0]}>
                    <boxGeometry args={[0.2, height, 0.24]} />
                    <meshStandardMaterial color={itemColor(buffer.item)} />
                  </mesh>
                </group>
              );
            })}
            {selected ? (
              <mesh position={[0, 1.5, 0]}>
                <boxGeometry args={[2.2, 0.08, 2.2]} />
                <meshBasicMaterial color="#fbbf24" />
              </mesh>
            ) : null}
          </group>
        );
      })}

      <Haulers isDay={isDay} />
    </group>
  );
}

const Haulers = memo(function Haulers({ isDay }: { isDay: boolean }): React.ReactElement {
  const bodyRef = useRef<THREE.InstancedMesh | null>(null);
  const wheelRef = useRef<THREE.InstancedMesh | null>(null);
  const cargoRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);

  useFrame(() => {
    const bodyMesh = bodyRef.current;
    const wheelMesh = wheelRef.current;
    const cargoMesh = cargoRef.current;
    if (bodyMesh === null || wheelMesh === null || cargoMesh === null) return;
    const scenario = getClientScenario();
    const { previous, latest, alpha } = getSimInterpolation();
    if (latest === null) {
      bodyMesh.count = 0;
      wheelMesh.count = 0;
      cargoMesh.count = 0;
      return;
    }
    const count = Math.min(latest.units.length, MAX_HAULERS);
    bodyMesh.count = count * 2;
    wheelMesh.count = count * 2;
    cargoMesh.count = count * 3;
    const setPart = (
      mesh: THREE.InstancedMesh,
      index: number,
      x: number,
      z: number,
      heading: number,
      localX: number,
      y: number,
      localZ: number,
      sx: number,
      sy: number,
      sz: number,
    ): void => {
      const world = localToWorldXZ(x, z, heading, localX, localZ);
      dummy.position.set(world.x, y, world.z);
      dummy.rotation.set(0, heading, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    };
    for (let i = 0; i < count; i++) {
      const unit = latest.units[i]!;
      const position = interpolatedUnitPosition(scenario, previous, latest, unit, alpha);
      const heading = unitHeading(scenario, latest, unit);
      const bodyIndex = i * 2;
      setPart(bodyMesh, bodyIndex, position.x, position.z, heading, 0, 0.38, 0, 0.85, 0.42, 1.35);
      color.set('#e2e8f0');
      bodyMesh.setColorAt(bodyIndex, color);
      setPart(bodyMesh, bodyIndex + 1, position.x, position.z, heading, 0, 0.68, 0.34, 0.62, 0.3, 0.5);
      color.set('#334155');
      bodyMesh.setColorAt(bodyIndex + 1, color);

      const wheelIndex = i * 2;
      setPart(wheelMesh, wheelIndex, position.x, position.z, heading, -0.46, 0.17, 0, 0.18, 0.34, 1.12);
      setPart(wheelMesh, wheelIndex + 1, position.x, position.z, heading, 0.46, 0.17, 0, 0.18, 0.34, 1.12);

      const cargoIndex = i * 3;
      if (unit.cargo !== null) {
        setPart(
          cargoMesh,
          cargoIndex,
          position.x,
          position.z,
          heading,
          0,
          0.82,
          -0.12,
          0.62,
          0.44,
          0.62,
        );
        color.set(itemColor(unit.cargo.item));
      } else {
        setPart(cargoMesh, cargoIndex, position.x, position.z, heading, 0, 0.82, -0.12, 0, 0, 0);
        color.set(cargoColor(null));
      }
      cargoMesh.setColorAt(cargoIndex, color);
      const headlightScale = isDay ? 0 : 1;
      setPart(
        cargoMesh,
        cargoIndex + 1,
        position.x,
        position.z,
        heading,
        -0.27,
        0.42,
        0.69,
        0.14 * headlightScale,
        0.1 * headlightScale,
        0.08 * headlightScale,
      );
      color.set('#fef08a');
      cargoMesh.setColorAt(cargoIndex + 1, color);
      setPart(
        cargoMesh,
        cargoIndex + 2,
        position.x,
        position.z,
        heading,
        0.27,
        0.42,
        0.69,
        0.14 * headlightScale,
        0.1 * headlightScale,
        0.08 * headlightScale,
      );
      cargoMesh.setColorAt(cargoIndex + 2, color);
    }
    bodyMesh.instanceMatrix.needsUpdate = true;
    if (bodyMesh.instanceColor !== null) bodyMesh.instanceColor.needsUpdate = true;
    wheelMesh.instanceMatrix.needsUpdate = true;
    cargoMesh.instanceMatrix.needsUpdate = true;
    if (cargoMesh.instanceColor !== null) cargoMesh.instanceColor.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={bodyRef}
        args={[undefined, undefined, MAX_HAULERS * 2]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.4} metalness={0.15} />
      </instancedMesh>
      <instancedMesh
        ref={wheelRef}
        args={[undefined, undefined, MAX_HAULERS * 2]}
        frustumCulled={false}
        castShadow
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#111827" roughness={0.85} />
      </instancedMesh>
      <instancedMesh
        ref={cargoRef}
        args={[undefined, undefined, MAX_HAULERS * 3]}
        frustumCulled={false}
        castShadow
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial />
      </instancedMesh>
    </>
  );
});


