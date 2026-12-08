import { createRunObservability } from './runObservability.js';
import { mockTrace, realTrace, failureTrace } from './gatewayTrace.js';
import { tokensOf } from '../../web/src/agent-run/tokenChain.js';

const SECRET_NAME = /(secret|pass(word|phrase)?|credential|authorization|private.?key|access.?key|api.?key)/i;
const TOKEN_VALUE = /eyJ[\w-]+\.[\w-]+\.[\w-]*/g;
function redactTokenValue(value, key = '') {
  if (SECRET_NAME.test(key)) return '[redacted]';
  if (Array.isArray(value)) return value.map((item) => redactTokenValue(item));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, redactTokenValue(item, name)]));
  if (typeof value === 'string' && value.includes('eyJ')) return value.replaceAll(TOKEN_VALUE, '[redacted token]');
  return value;
}
export function consoleEvidence(run) {
  const source = run.source === 'real' ? 'real' : 'mock';
  return {
    hops: run.hops || [],
    tokens: tokensOf(run.hops || []).map((token, index) => source === 'real' ? { ...redactTokenValue(token), id: `real-token-${index + 1}`, raw: null, label: 'REAL' } : { ...token, label: 'MOCK' }),
  };
}
// The dedicated evidence route is safe by default. Run responses retain the original adapter shape.
export async function preparedEvidence(run) {
  if (run.source !== 'real') return { hops: run.hops || [], ...consoleEvidence(run), trace: gatewayTrace(run), record: await runRecord(run) };
  return {
    ...consoleEvidence(run),
    hops: redactTokenValue(run.hops || []),
    ...redactTokenValue({ trace: gatewayTrace(redactTokenValue(run)), record: await runRecord(redactTokenValue(run)) }),
  };
}

const collector = createRunObservability({ readers: [] });
const LAYERS = ['person', 'agent', 'authorize', 'privilege', 'gateway', 'resource'];
const layerMap = { idp: 'person', mcp: 'resource', a2a: 'resource', api: 'resource', llm: 'resource', registry: 'privilege', lab: 'agent' };
const layerOf = (hop) => hop.from === 'agent' && hop.to !== 'agent' ? hop.to
  : hop.to === 'agent' && hop.from !== 'agent' ? hop.from
    : ['gateway', 'authorize'].includes(hop.from) ? hop.to : hop.from;
const failedAttempt = (hop, source) => source === 'real' && hop.kind === 'upstream-failure';
const outcomeOf = (hop) => hop.verdict === 'deny' ? 'refused' : hop.verdict === 'ok' ? 'allowed' : 'info';
const PRODUCTS = { agent: 'lab-agent', person: 'pingfederate', idp: 'pingfederate', authorize: 'pinggateway', privilege: 'privilege-gateway', gateway: 'privilege-gateway', 'Privilege gateway': 'privilege_gateway', mcp: 'mcp-server', a2a: 'partner-agent', api: 'resource-server', llm: 'model-provider', registry: 'privilege-gateway', lab: 'local-bridge', 'resource server': 'mcp-server', resource: 'mcp-server' };
const productOf = (layer, name) => PRODUCTS[layer] || PRODUCTS[name] || 'lab-agent';
const aggregateOf = (layer) => layerMap[layer] || layer;
const blank = (layer, source, reason) => ({ layer, products: [], reason, ...(source === 'mock' ? { simulated: [] } : { responses: [] }) });
const reasonFor = (layer, source) => source === 'mock' ? `The ${productOf(layer)} has no event in this chapter's simulated route.` : `No product log was read for ${productOf(layer)}; only direct upstream responses appear where the run observed them.`;

export async function runRecord(run, startedAt = run.startedAt || run.createdAt, endedAt = run.endedAt || run.createdAt) {
  const source = run.source === 'real' ? 'real' : 'mock';
  const layers = LAYERS.map((layer) => blank(layer, source, reasonFor(layer, source)));
  for (const hop of run.hops || []) {
    if (source === 'real' && hop.response?.status == null && !failedAttempt(hop, source)) continue;
    for (const name of [...new Set([layerOf(hop), hop.from, hop.to].map(aggregateOf))]) {
      const layer = layers.find((item) => item.layer === name);
      if (!layer) continue;
      const event = { at: source === 'real' ? hop.at || run.endedAt || run.createdAt : hop.at || run.startedAt || run.createdAt, product: productOf(layer, name), outcome: failedAttempt(hop, source) ? 'info' : outcomeOf(hop), message: hop.title || hop.label || hop.kind, detail: source === 'real' ? failedAttempt(hop, source) ? `Attempted exchange failed before an upstream response; response null. ${hop.narrative || hop.fact || ''}` : `Lab-rendered direct upstream response; HTTP ${hop.response.status}. ${hop.fact || ''}` : `${hop.narrative || hop.fact || 'In-process simulation.'} Synthetic run ${run.id}.` };
      layer[source === 'mock' ? 'simulated' : 'responses'].push(event);
    }
  }
  const missingByLayer = new Map();
  for (const hop of (run.hops || []).filter((item) => source === 'real' && item.response?.status == null && !failedAttempt(item, source))) {
    for (const name of [...new Set([layerOf(hop), hop.from, hop.to].map(aggregateOf))]) missingByLayer.set(name, `Attempted exchange failed before an upstream response: ${hop.narrative || hop.fact || hop.title}. The failure is in the gateway trace with response null.`);
  }
  for (const layer of layers) if (missingByLayer.has(layer.layer)) layer.reason = `${layer.reason} ${missingByLayer.get(layer.layer)}`;
  return collector.collectRun({ runId: run.id, startedAt, endedAt, layers, source });
}

const isGateway = (hop) => hop.from === 'gateway' || hop.to === 'gateway';
const responseExchange = (_run, hop) => ({ step: hop.n, title: hop.title, status: hop.response?.status, trace: mockTrace({
  url: hop.request?.url, rpc: hop.request?.body, requestHeaders: hop.request?.headers,
  status: hop.response?.status, headers: hop.response?.headers, body: hop.response?.body,
  decisions: [{ id: `gateway-hop-${hop.n}`, label: hop.title, outcome: hop.verdict === 'deny' ? 'fail' : hop.verdict === 'skip' ? 'skipped' : 'pass', evidence: hop.narrative }],
  record: 'In-process simulated exchange; no gateway product log was read.',
}) });

export function gatewayTrace(run) {
  const hops = (run.hops || []).filter((hop) => run.chapter === 'c1' && ['tool-read', 'tool-dispatched', 'policy-refusal', 'agent-key-check', 'upstream-failure'].includes(hop.kind) && isGateway(hop));
  if (!hops.length) return [];
  if (run.source !== 'real') return hops.map((hop) => responseExchange(run, hop));
  return hops.map((hop) => {
    if (hop.response?.status == null) return { step: hop.n, title: hop.title, status: null, trace: failureTrace({ url: hop.request?.url, requestHeaders: hop.trace?.requestHeaders || hop.request?.headers, rpc: hop.request?.body, error: hop.narrative || hop.fact || 'The attempted exchange failed before an upstream response.' }) };
    const record = `Captured direct upstream HTTP ${hop.response.status}; request and response sanitized by the lab. No gateway product log was read.`;
    return { step: hop.n, title: hop.title, status: hop.response?.status, trace: realTrace({
      url: hop.request?.url, requestHeaders: hop.trace?.requestHeaders || hop.request?.headers,
      rpc: hop.request?.body,
      status: hop.response?.status, headers: hop.trace?.responseHeaders || hop.response?.headers, body: hop.response?.body,
      credential: 'agent-key', detail: hop.fact,
      record, at: hop.at, requestId: hop.trace?.requestId || hop.response?.headers?.['x-request-id'] || hop.response?.headers?.['request-id'],
    }) };
  });
}
