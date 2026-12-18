import { useEffect, useRef } from 'react';
import type { Scenario, WorldState } from '../contracts';
import { getClientScenario, getSimState } from './sim-client';

const ITEM_COLORS: Record<string, string> = {
  iron_ore: '#94a3b8',
  copper_ore: '#f9734a',
  plate: '#f5c451',
  wire: '#e879f9',
  gear: '#60a5fa',
  module: '#34d399',
};

const STATUS_COLORS: Record<string, string> = {
  running: '#34d399',
  starved: '#fbbf24',
  blocked: '#f87171',
  unpowered: '#64748b',
  disabled: '#334155',
};

export function DebugCanvas(): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = (): void => {
      const canvas = canvasRef.current;
      if (canvas !== null) {
        const state = getSimState();
        if (state !== null) drawScene(canvas, getClientScenario(), state);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} className="debug-canvas" aria-label="Factory debug view" />;
}

function drawScene(canvas: HTMLCanvasElement, scenario: Scenario, state: WorldState): void {
  const ctx = canvas.getContext('2d');
  if (ctx === null) return;
  const dpr = window.devicePixelRatio || 1;
  const cssW = Math.max(320, canvas.clientWidth);
  const cssH = Math.max(240, canvas.clientHeight);
  const targetW = Math.floor(cssW * dpr);
  const targetH = Math.floor(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = '#08121c';
  ctx.fillRect(0, 0, cssW, cssH);

  const pad = 24;
  const scale = Math.min(
    (cssW - pad * 2) / scenario.grid.w,
    (cssH - pad * 2) / scenario.grid.h,
  );
  const offsetX = (cssW - scale * scenario.grid.w) / 2;
  const offsetY = (cssH - scale * scenario.grid.h) / 2;
  const px = (x: number): number => offsetX + x * scale;
  const py = (y: number): number => offsetY + y * scale;

  // Grid and river.
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= scenario.grid.w; x += 2) {
    ctx.beginPath();
    ctx.moveTo(px(x), py(0));
    ctx.lineTo(px(x), py(scenario.grid.h));
    ctx.stroke();
  }
  for (let y = 0; y <= scenario.grid.h; y += 2) {
    ctx.beginPath();
    ctx.moveTo(px(0), py(y));
    ctx.lineTo(px(scenario.grid.w), py(y));
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(30, 64, 105, 0.55)';
  ctx.fillRect(px(15), py(0), scale * 2, scale * scenario.grid.h);

  const nodeById = new Map(scenario.nodes.map((node) => [node.id, node]));
  const crossingByEdge = new Map<string, number>();
  for (let c = 0; c < scenario.crossings.length; c++) {
    for (const edgeId of scenario.crossings[c]!.edges) crossingByEdge.set(edgeId, c);
  }

  // Edges.
  for (let e = 0; e < scenario.edges.length; e++) {
    const edge = scenario.edges[e]!;
    const from = nodeById.get(edge.from);
    const to = nodeById.get(edge.to);
    if (from === undefined || to === undefined) continue;
    const crossing = crossingByEdge.get(edge.id);
    const closed = crossing !== undefined && state.crossingOpen[crossing] === false;
    ctx.strokeStyle = closed ? '#ef4444' : crossing !== undefined ? '#38bdf8' : '#1e3a4a';
    ctx.lineWidth = (crossing !== undefined ? 3 : 1.5) + (state.edgeLoad[e] ?? 0) * 0.5;
    ctx.beginPath();
    ctx.moveTo(px(from.x), py(from.y));
    ctx.lineTo(px(to.x), py(to.y));
    ctx.stroke();
  }

  // Machines and buffers.
  for (let m = 0; m < scenario.machines.length; m++) {
    const def = scenario.machines[m]!;
    const machine = state.machines[m]!;
    const node = nodeById.get(def.node);
    if (node === undefined) continue;
    const cx = px(node.x);
    const cy = py(node.y);
    const w = Math.max(18, scale * 1.15);
    const h = Math.max(14, scale * 0.85);
    ctx.fillStyle = STATUS_COLORS[machine.status] ?? '#475569';
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(def.id, cx, cy - h / 2 - 2);

    // Input buffers on the left, output buffers on the right.
    const barW = Math.max(3, scale * 0.16);
    const barMaxH = Math.max(10, scale * 0.7);
    for (let b = 0; b < machine.in.length; b++) {
      const ratio = Math.min(1, machine.in[b]!.stock / Math.max(1, def.bufferCap));
      const bx = cx - w / 2 - (b + 1) * (barW + 1);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.fillRect(bx, cy + barMaxH / 2 - barMaxH, barW, barMaxH);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(bx, cy + barMaxH / 2 - ratio * barMaxH, barW, ratio * barMaxH);
    }
    for (let b = 0; b < machine.out.length; b++) {
      const ratio = Math.min(1, machine.out[b]!.stock / Math.max(1, def.bufferCap));
      const bx = cx + w / 2 + 1 + b * (barW + 1);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.fillRect(bx, cy + barMaxH / 2 - barMaxH, barW, barMaxH);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(bx, cy + barMaxH / 2 - ratio * barMaxH, barW, ratio * barMaxH);
    }
  }

  // Nodes.
  for (const node of scenario.nodes) {
    ctx.beginPath();
    ctx.arc(px(node.x), py(node.y), 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#94a3b8';
    ctx.fill();
  }

  // Units.
  for (const unit of state.units) {
    let x: number;
    let y: number;
    const at = unit.at;
    if (at.kind === 'node') {
      const node = nodeById.get(at.node);
      if (node === undefined) continue;
      x = px(node.x);
      y = py(node.y);
    } else {
      const edgeId = at.edge;
      const edge = scenario.edges.find((candidate) => candidate.id === edgeId);
      if (edge === undefined) continue;
      const from = nodeById.get(edge.from);
      const to = nodeById.get(edge.to);
      if (from === undefined || to === undefined) continue;
      const ratio = Math.min(1, Math.max(0, at.t / Math.max(1, at.tEnd)));
      x = px(from.x + (to.x - from.x) * ratio);
      y = py(from.y + (to.y - from.y) * ratio);
    }
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = unit.cargo === null ? '#e2e8f0' : ITEM_COLORS[unit.cargo.item] ?? '#f472b6';
    ctx.fill();
    ctx.strokeStyle = unit.wait > 0 ? '#ef4444' : '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
