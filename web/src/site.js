// PingAir content only. Every action below is a verbatim What to type prompt.
export const CHAPTER_PROMPTS = {
  c1: 'List the booking tools and try book-trip against the full, limited and blocked doors. Show which writes are permitted.',
  c2: 'Apply the active Cedar policy to this trip. Refuse only the forbidden health check; keep the booking tools available.',
  c3: 'Hand my Zürich hotel research to the AWS Bedrock AgentCore partner through the AI Control gateway. Keep my identity in the actor chain.',
  c4: 'Authenticate this travel agent with its own identity provider’s JWT. No shared gateway secret; reject the wrong issuer.',
  c5: 'Book this specific Zürich itinerary as the declared travel intent. Refuse a payroll lookup because it is outside that intent.',
  c6: 'Inspect this hostile travel instruction with AI Guard enabled before it reaches the model. Show me the refusal.',
  c7: 'Check this tool result for an account number and redact it before the agent uses it. Keep the rest of the tool result available.',
  c8: 'Use the Model Armor AI Guard provider on this LLM request. Compare the enforcing result with monitor-only logging.',
  c9: 'Run this itinerary summary within my allowed model, request rate and token budget. Refuse a disallowed model explicitly.',
  c10: 'Answer a similar Zürich itinerary question from the cache if it meets strictness. Do not invoke the model on a hit.',
  c11: 'Send my OpenAI-format trip request through the localhost sidecar to Polaris, keeping the bridge hop in the trace.',
  c12: 'Show where the self-hosted AI Control gateway and agents handle my request. Which calls stay in my environment?',
  c13: 'Start with an audit-only policy for the travel tools discovered on my laptop. Do not block anything until I opt in.',
  c14: 'Index itinerary ZRH-204 with SearchIndexTool. Keep it held until Jordan Lee approves separately, then let me retry it once.',
};
const PROMPTS = Object.entries(CHAPTER_PROMPTS).map(([id, text]) => ({ id, text, outcome: ['c5', 'c6', 'c7', 'c8', 'c13'].includes(id) ? 'narrowed' : ['c2', 'c4', 'c9', 'c10'].includes(id) ? 'refused' : 'allowed', title: id.toUpperCase() }));
export default {
  nav: [
    { label: 'Your trip', prompt: CHAPTER_PROMPTS.c1 },
    { label: 'Plan a stay', prompt: CHAPTER_PROMPTS.c3 },
  ],
  hero: {
    title: 'Your trip. Your agent. Clear boundaries.',
    blurb: 'Meet your PingAir personal travel assistant. Explore how AI Control (formerly PingOne Privilege) governs tools, identity, policies and model calls in one conversation.',
  },
  assistant: 'PingAir personal assistant',
  section: 'A travel day with explicit protection',
  cards: [
    { id: 'trip', title: 'Book within your permission', sub: 'Compare full, limited and blocked MCP doors for the same trip.', cta: 'Explore tool access', prompt: CHAPTER_PROMPTS.c1 },
    { id: 'hotel', title: 'Ask a partner for a stay', sub: 'Delegate hotel research with the passenger’s identity in the actor chain.', cta: 'Hand off securely', prompt: CHAPTER_PROMPTS.c3 },
    { id: 'safety', title: 'Keep sensitive details protected', sub: 'See a finding masked without losing the rest of your itinerary.', cta: 'Protect my content', prompt: CHAPTER_PROMPTS.c7 },
  ],
  trips: { title: 'Already planning Zürich?', blurb: 'Your agent can check that the action matches this itinerary’s declared intent.', cta: 'Check my itinerary', prompt: CHAPTER_PROMPTS.c5 },
  fine: 'A local, scripted demonstration. Travel details and outcomes are made up for this lab. No live tenant, model, gateway or source lab is contacted in Mock.',
  story: { header: 'AI Control: one PingAir day', lead: 'One personal assistant. Fourteen clear boundaries. Follow the decisions behind a simulated travel request.' },
};
export { PROMPTS };
