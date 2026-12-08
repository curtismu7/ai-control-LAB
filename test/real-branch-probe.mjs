// Used only against a disposable source copy by scripts/prove-real-branches.mjs.
// This never weakens or bypasses the tracked app's owner-blocked responses.
import assert from 'node:assert/strict';
import { DEFINITIONS, realChapter } from '../server/src/chapters/index.js';
const id = process.env.AIC_BRANCH_PROBE;
if (!DEFINITIONS.some((chapter) => chapter.id === id)) throw new Error('AIC_BRANCH_PROBE must name C1-C14.');
const domains = { gateway: 'gateway.control.test', pf: 'pf.identity.test', a2a: 'a2a.control.test', model: 'models.control.test', console: 'console.control.test' };
const env = {
  PGC_GW_URL: `https://${domains.gateway}`,
  PGC_GW_KEY_LAB_AICONTROL_FULL: 'full-secret', PGC_GW_KEY_LAB_AICONTROL_LIMITED: 'limited-secret', PGC_GW_KEY_LAB_AICONTROL_BLOCKED: 'blocked-secret',
  PF_ISSUER: `https://${domains.pf}/issuer`, PF_CLIENT_ID: 'cedar-client', PF_CLIENT_SECRET: 'cedar-secret', PF_SCOPE: 'read', DOOR_URL: `https://${domains.gateway}/lab-pftoken-full/mcp`,
  AWS_AGENT_A2A_URL: `https://${domains.a2a}/aws-agent-zurich/a2a`, MAIN_AGENT_KEY: 'a2a-secret',
  WI_REAL_GATEWAY_URL: `https://${domains.gateway}`, WI_REAL_PF_URL: `https://${domains.pf}`, WI_REAL_CLIENT_ID: 'wi-client', WI_REAL_CLIENT_SECRET: 'wi-secret', WI_REAL_AGENT_APP: 'lab-pftoken-full',
  MA_LLM_URL: `https://${domains.model}/llm/anthropic`, MA_LLM_MODEL: 'meridian-pro', MA_LLM_KEY: 'lab-meridian-llm-key', MA_LLM_KEY_GUARDED: 'lab-meridian-llm-guarded-key',
  PRIV_LOG_CONSOLE_URL: `https://${domains.console}`, PRIV_LOG_CONSOLE_TENANT: 'acme', PRIV_EXPLORER_API_KEY: 'console-key', PRIV_EXPLORER_API_SECRET: 'console-secret',
  PMA_LLM_GATEWAY_URL: `https://${domains.model}`, PMA_LLM_VIRTUAL_KEY: 'pma-secret', PMA_LLM_MODEL: 'meridian-pro', PMA_LLM_INSPECTOR_PATH: '/inspect',
  PRL_LLM_GATEWAY_URL: `https://${domains.model}`, PRL_LLM_VIRTUAL_KEY: 'prl-secret', PRL_LLM_MODEL: 'meridian-pro',
  PSC_LLM_GATEWAY_URL: `https://${domains.model}`, PSC_LLM_VIRTUAL_KEY: 'psc-secret', PSC_LLM_MODEL: 'meridian-pro',
  POLARIS_LLM_BASE_URL: `https://${domains.model}/v1`, POLARIS_LLM_VIRTUAL_KEY: 'polaris-secret', POLARIS_LLM_MODEL: 'anthropic.Polaris.Model.Smart.Medium',
  HMLAB_REAL_URL: `https://${domains.gateway}/opensearch-hitl2/mcp`, HMLAB_REAL_AGENT_KEY: 'hitl-secret',
};
const chapter = DEFINITIONS.find((entry) => entry.id === id);
await assert.rejects(realChapter(id, chapter.prompt.text, { door: 'all' }, { env, fetchImpl: async () => { throw new Error('A removed chapter must not call its upstream.'); } }), (error) => {
  assert.equal(error.code, `branch_removed_${id}`);
  assert.equal(error.message, `REMOVED REAL BRANCH ${id}.`);
  return true;
});
