import { describe, expect, it } from 'vitest';
import { PlayerCommandSchema } from '../src/contracts';
import { SUITE_DISRUPTIONS, renderSuiteMarkdown } from '../experiments/suite';

describe('generality suite configuration (steer 2026-12-18 B)', () => {
  it('defines the six requested disruptions with valid commands', () => {
    expect(SUITE_DISRUPTIONS).toHaveLength(6);
    expect(SUITE_DISRUPTIONS.map((entry) => entry.id)).toEqual([
      'central_closed_600',
      'south_closed_600',
      'both_closed_300',
      'cut_power_firm_50_1200',
      'slow_loaded_units_3_900',
      'slow_machine_refinery_3_900',
    ]);
    for (const disruption of SUITE_DISRUPTIONS) {
      expect(disruption.commands.length).toBeGreaterThan(0);
      for (const command of disruption.commands) {
        expect(PlayerCommandSchema.safeParse(command).success).toBe(true);
      }
    }
  });

  it('renders the suite table with all arms', () => {
    const markdown = renderSuiteMarkdown({
      generatedAt: '2026-12-18T00:00:00.000Z',
      horizon: 2400,
      modelRunsPerDisruption: 3,
      disruptions: [
        {
          id: 'central_closed_600',
          label: 'central bridge closed 600',
          commands: SUITE_DISRUPTIONS[0]!.commands,
          defaultExports: 45,
          congestionExports: 54,
          mutationBudgetSeconds: 2,
          mutationExports: 50,
          mutationEvaluated: 100,
          modelRuns: [1, 2, 3].map((run) => ({
            run,
            forecastExports: 53,
            secondsToFirstCommit: 1.2,
            secondsToBestCommit: 2.3,
            wallSeconds: 2.4,
            calls: 3,
            completionTokens: 400,
            promptTokens: 2000,
            servedModels: ['auto'],
            status: 'committed',
            commits: 1,
            heuristicReferenceExports: 54,
          })),
        },
      ],
    });
    expect(markdown).toContain('central bridge closed 600');
    expect(markdown).toContain('53 / 53 / 53');
    expect(markdown).toContain('Mutation-only');
    expect(markdown).toContain('Model + mutations (3 runs)');
  });
});
