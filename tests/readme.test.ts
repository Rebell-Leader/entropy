import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

describe('README disclosure and measured results (steer 2026-12-18 P7/P8)', () => {
  it('lists the full outside-Nexus contribution and review work', () => {
    expect(readme).toContain(
      'Claude (Anthropic), outside Nexus, wrote: the planning documents in `docs/`',
    );
    expect(readme).toContain('the work-package briefs in `build/`');
    expect(readme).toContain('the runner script `build/run.sh`');
    expect(readme).toContain('the reviewer notes in `build/steer-log/`');
    expect(readme).toContain('the reviewer entries in `docs/decisions.md`');
    expect(readme).toContain('Claude reviewed each work package');
    expect(readme).toContain('re-ran `npm run check` and the experiment scripts');
    expect(readme).toContain('opened the running page in a browser');
    expect(readme).toContain('wrote the steering notes that the coding agent then implemented');
    expect(readme).toContain(
      'All application code, tests, fixtures, prompts, scenario tuning and deployment configuration were written by open-weight models through OpenCode on Fireworks Nexus (`auto`)',
    );
    expect(readme).toContain('`BUILD_LOG.md` lists every session.');
    expect(readme).toContain(
      'Runtime inference: controller generation and command parsing call Nexus Auto (`auto`).',
    );
  });

  it('copies the generality suite table and live proposal numbers', () => {
    for (const row of [
      '| central bridge closed 600 | 45 | 54 | 51 (14.6s) | 54 / 54 / 55 |',
      '| south bridge closed 600 | 56 | 57 | 59 (14.4s) | 58 / 58 / 58 |',
      '| both bridges closed 300 | 50 | 53 | 55 (11.1s) | 54 / 52 / 55 |',
      '| cut_power firm 50% for 1200 | 53 | 53 | 55 (18.8s) | 57 / 56 / 56 |',
      '| slow_loaded_units factor 3 for 900 | 44 | 46 | 52 (8.1s) | 51 / 51 / 51 |',
      '| slow_machine refinery factor 3 for 900 | 44 | 44 | 47 (14.5s) | 47 / 47 / 47 |',
    ]) {
      expect(readme).toContain(row);
    }
    expect(readme).toContain(
      'Mutation-only search matched or beat the model arm in 4 of 6 disruptions at equal wall time.',
    );
    expect(readme).toContain(
      'Mutation-only search and the model arm beat the default controller in every disruption; the hand-written controller ties it in two.',
    );
    expect(readme).toContain('Model + mutations (3 runs)');
    expect(readme).toContain('docs/results/suite.svg');
    expect(readme).toContain('The model + mutations arm is the full loop');
    expect(readme).toContain('20/20 proposals valid');
    expect(readme).toContain('19/20 proposals valid (95.0%)');
    expect(readme).toContain('median latency 1214 ms');
    expect(readme).toContain('median completion tokens 414.5');
    expect(readme).toContain('`deepseek-v4p1-flash-1214-ultrafast`');
    expect(readme).toContain('`glm-5p3`');
  });

  it('names the public Vercel URL and deployment notes', () => {
    expect(readme).toContain('https://entropy-ten-pied.vercel.app');
    expect(readme).toContain('Vercel static client plus Node serverless function');
    expect(readme).toContain('npm run build:vercel');
    expect(readme).toContain('account spend cap is the reliable limit');
  });
});
