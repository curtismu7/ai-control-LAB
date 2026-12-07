import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildAutoStory, toApi } from './story/autoScript.js';
import { parseOverrides } from './story/captions.js';
import { loadCustomerConfig, fillCast } from './customerConfig.js';

// Auto Story is data only. This lab-owned route keeps the shared toApi call visible while
// allowing optional words-only overrides; no hop wording, order or trigger is authored here.
export function storyRoute({ site, prompts, runs, captionsPath = fileURLToPath(new URL('../../story/captions.md', import.meta.url)), cast = loadCustomerConfig() }) {
  const overrides = existsSync(captionsPath) ? parseOverrides(readFileSync(captionsPath, 'utf8')) : null;
  return fillCast(toApi(buildAutoStory({ site: fillCast(site, cast), prompts, runs, mode: 'mock', overrides }), overrides), cast);
}
