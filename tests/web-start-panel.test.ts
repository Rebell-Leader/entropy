import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { START_PANEL_COPY, sidePanelHeading } from '../src/web/StartPanel';

const styles = readFileSync(new URL('../src/web/styles.css', import.meta.url), 'utf8');

describe('WP11 task 2 start panel and footer', () => {
  it('uses the challenge copy and one-click actions', () => {
    expect(START_PANEL_COPY).toEqual({
      heading: 'Can you break a factory that rewrites its own code?',
      line: 'Three disruptions. Three minutes. How low can you push its output?',
      primary: 'Start chaos round',
      secondary: 'Free play',
      note:
        "An open model writes the factory's control code while you play. Every rewrite is tested in simulation before it is deployed.",
    });
  });

  it('shows the side-panel heading for a round and free play', () => {
    expect(sidePanelHeading(true, 3)).toBe('Your move · 3 disruptions left');
    expect(sidePanelHeading(true, 1)).toBe('Your move · 1 disruption left');
    expect(sidePanelHeading(false, 3)).toBe('Pick something to disrupt');
  });

  it('keeps the start panel compact and styles the primary action and More menu', () => {
    expect(styles).toMatch(/\.start-panel\s*\{[^}]*width:\s*min\(560px/);
    expect(styles).not.toMatch(/\.start-panel\s*\{[^}]*overflow(?:-y)?:\s*auto/);
    expect(styles).toMatch(/\.start-primary\s*\{[^}]*background:\s*var\(--accent-flow\)/);
    expect(styles).toMatch(/\.controls button\.primary\s*\{[^}]*background:\s*var\(--accent-flow\)/);
    expect(styles).toContain('.more-menu');
  });
});
