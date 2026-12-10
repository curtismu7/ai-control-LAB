import { describe, expect, it } from 'vitest';
import { runGovernance } from './runGovernance.js';
import { mockChapter } from '../../server/src/chapters/mock.js';
import { PROMPTS } from '../../server/src/chapters/prompts.js';


describe('one run outcome', () => {
  it('keeps independent C1 comparisons MIXED without erasing terminal single-request refusals', () => {
    for (const prompt of PROMPTS) {
      const run = mockChapter(prompt.id);
      const governance = runGovernance(run);
      if (prompt.id === 'c1') expect(run.decision.outcome).toBe('MIXED');
      if (['c2', 'c5', 'c8'].includes(prompt.id)) expect(run.decision.outcome).toBe('DENY');
      if (governance) expect(governance.outcome, prompt.id).toBe(run.decision.outcome);
      if (['c3', 'c4', 'c6', 'c7', 'c9', 'c10', 'c11', 'c12', 'c13'].includes(prompt.id)) expect(run.decision.outcome).toBe(prompt.id === 'c6' ? 'DENY' : 'PERMIT');
    }
    expect(PROMPTS).toHaveLength(14);
  });

  it('retains an explicit API error even if earlier hops were permitted', () => {
    const run = { ...mockChapter('c3'), decision: { outcome: 'ERROR', text: 'The adapter failed.' } };
    expect(runGovernance(run)).toMatchObject({ outcome: 'ERROR', source: 'mock' });
    expect(runGovernance(run).text).toContain(': ERROR');
  });
});
