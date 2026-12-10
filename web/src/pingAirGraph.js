// A neutral map of actors, not a recorded request flow. The kit replaces these
// blank placeholder routes with the current run's reported actors and routes.
export const PING_AIR_GRAPH = {
  nodes: [
    { id: 'agent', label: 'PingAir passenger agent', sub: 'Requests travel help' },
    { id: 'privilege', label: 'AI Control identity', sub: 'Agent identity & controls' },
    { id: 'gateway', label: 'AI Control gateway', sub: 'Routes permitted requests' },
    { id: 'mcp', label: 'MCP travel tools', sub: 'Travel operations' },
    { id: 'llm', label: 'Travel model', sub: 'Model boundary' },
    { id: 'hitl', label: 'Travel approver', sub: 'Human approval when required' },
  ],
  edges: [
    { source: 'agent', target: 'privilege' },
    { source: 'privilege', target: 'gateway' },
    { source: 'gateway', target: 'privilege' },
    { source: 'gateway', target: 'mcp' },
    { source: 'gateway', target: 'llm' },
    { source: 'privilege', target: 'hitl' },
  ],
};

// C14's hop format names the approval-record channel `slack`; it is not an
// external Slack delivery. Present that channel as the neutral Travel approver
// on every graph, without editing the recorded transcript or evidence fields.
export function reconcilePingAirActors(hops = []) {
  if (!hops.some((hop) => hop?.kind === 'slack-approval' && hop.to === 'slack')) {
    return { graph: PING_AIR_GRAPH, hops };
  }
  const point = (id) => id === 'slack' ? 'hitl' : id;
  return {
    graph: { ...PING_AIR_GRAPH, edges: PING_AIR_GRAPH.edges.map((edge) => ({ ...edge, source: point(edge.source), target: point(edge.target) })) },
    hops: hops.map((hop) => hop.to === 'slack' ? { ...hop, to: 'hitl' } : hop),
  };
}
