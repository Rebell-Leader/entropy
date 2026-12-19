import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('../src/web/styles.css', import.meta.url), 'utf8');

describe('page palette and responsive layout (WP8 step 7)', () => {
  it('uses one graphite, orange-flow, cyan-power palette with status-only green/red', () => {
    expect(styles).toContain('--bg: #14181d');
    expect(styles).toContain('--accent-flow: #f97316');
    expect(styles).toContain('--accent-power: #22d3ee');
    expect(styles).toContain('--status-good: #22c55e');
    expect(styles).toContain('--status-bad: #ef4444');
    expect(styles).not.toMatch(/#38bdf8|#0ea5e0|#a78bfa|#60a5fa/i);
  });

  it('wraps the HUD and controls and has compact/wide layout breakpoints', () => {
    expect(styles).toMatch(/\.top-strip\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(styles).toMatch(/\.controls\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(styles).toContain('@media (max-width: 1439px)');
    expect(styles).toContain('@media (min-width: 1600px)');
  });

  it('keeps the round end card compact with five tiles and no scrollbar', () => {
    expect(styles).toMatch(/\.round-card\s*\{[^}]*overflow:\s*hidden/);
    expect(styles).toMatch(/\.round-card-stats\s*\{[^}]*grid-template-columns?:\s*repeat\(5/);
    expect(styles).not.toMatch(/\.round-card\s*\{[^}]*overflow-y:\s*auto/);
  });

  it('uses the L1 grid rows and exact chart/tray heights', () => {
    expect(styles).toMatch(/\.app-shell\s*\{[^}]*display:\s*grid/);
    expect(styles).toMatch(
      /\.app-shell\s*\{[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\) 90px auto auto/,
    );
    expect(styles).toMatch(/\.live-chart\s*\{[^}]*height:\s*90px/);
    expect(styles).toMatch(/\.candidate-tray\s*\{[^}]*height:\s*170px/);
    expect(styles).toMatch(/\.candidate-tray\.collapsed\s*\{[^}]*height:\s*36px/);
  });
});
