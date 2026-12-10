// One run, one summary: preserve the recorded decision while keeping the kit governance source/tools.
import { governanceOf } from './agent-run/governance.js';

export function runGovernance(run) {
  if (!run) return null;
  const outcome = run.decision?.outcome;
  const governance = governanceOf(run.hops || []);
  if (!outcome) return governance;
  if (!governance) return { outcome, source: run.source || 'unknown', tools: [], text: `Run outcome (${run.source || 'source not stated'}): ${outcome}` };
  if (governance.outcome === outcome) return governance;
  return { ...governance, outcome, text: governance.text.replace(/: [^·]+/, `: ${outcome}`) };
}
