# AI Control features: one PingAir day — talk track

## Open

PingAir and its travel details are fictional; the assistant is scripted. Start in Mock, on the consumer Site, open the personal agent and choose a prompt. Show details keeps the same conversation and run while opening all five Evidence views. Sequence is the default; Run record is off. Mock is simulated and offline; Real is an owner-only live check, not a silent Mock replay.

## C1 — MCP: allow all, allow some, block

Compare the full, limited and blocked doors. Full serves the booking call, limited discovers only seven read-only tools and refuses the write, and blocked refuses discovery. A refusal is a working boundary. Real needs the three `lab-aicontrol-*` doors and owner policy verification.

## C2 — Cedar policy

Apply the active Cedar policy to the trip. Only the named health check is refused; the CountTool control remains available. The evidence includes the policy text and does not turn an HTTP success into a policy claim. Real uses the existing `lab-pftoken-full` Active block gate.

## C3 — A2A with AWS

The partner card is discovered before `message/send`. Zürich hotel research crosses the named gateway and the returned actor chain preserves identity. Mock makes the hand-off legible; Real must not invent an `act` claim that the upstream did not return.

## C4 — Federated identities

The agent authenticates with a JWT from its own issuer, without a shared gateway secret. The wrong issuer is refused. The browser never receives the client secret or JWT. Real selects the existing `lab-pftoken-full` door and PFtoken NonHumanIdentity through `WI_REAL_*`. Local verification uses gateway/PF stubs only; the owner separately observed a matching PF token audience and tools/list 200.

## C5 — Intent

The declared itinerary intent matches the booking call; payroll is outside that intent and is never called. This is an explicit control boundary, not a prompt hoping the model behaves. Real needs enforced out-of-intent policy and a named key/door; intent inventory alone is not enforcement.

## C6 — AI Guard

With AI Guard enabled, the hostile travel instruction is stopped before the model and the refusal is shown. Turn the guard off in Mock to see the warning: requests pass through uninspected and this is not recommended. Real guard-off is a read-only configuration observation, never an unguarded live comparison.

## C7 — Content Protection

Change the account-number action to redact. The account value disappears while the useful remainder of the tool result survives; compare block versus redact. Real only reads and projects non-secret configuration fields; detector editing stays in Mock and a configuration read is not presented as an observed redaction.

## C8 — LLM protection

The same Model Armor finding can enforce a refusal or remain monitor-only. The evidence distinguishes those outcomes instead of presenting logging as prevention. Real accepts only a named inspector verdict and records unknown replies without inventing a guard decision.

## C9 — Model access limits

The itinerary summary uses the permitted model, rate and token budget. A disallowed model receives an explicit prompt refusal, not a timeout or a retry loop. Real observes one bounded model response and an actual 429 when returned; it does not infer budget internals.

## C10 — Semantic cache

A similar itinerary question can be served by the cache, and an explicit hit observation proves that the provider was skipped. Similar wording, speed or latency alone is not proof. Real performs two sequential observations and stops if the first is refused.

## C11 — Sidecar

The OpenAI-format trip request uses the Polaris transport and records the gateway response. The separate claim that a localhost sidecar bridged the call at port 9193 remains UNVERIFIED until the owner supplies that hop's evidence. The lab never fills the gap with a synthetic hop in Real.

## C12 — Self-hosted

Follow which gateway, agent, policy and internal-tool calls stay within the environment. Do not infer a cross-environment call that the evidence does not show. The internal call is synthetic in Mock; Real needs an owner-defined read-only inventory operation and locality evidence.

## C13 — Personal Agents

Discovery starts audit-only. The travel tools can be classified and viewed without blocking anything; enforcement requires an explicit opt-in and a scoped policy. Real needs a read-only discovered-agent inventory operation, so the lab does not invent console coverage.

## C14 — Slack HITL

Alex Morgan's indexing request stays held until Jordan Lee, a separate eligible approver with push sign-in, decides it. Approval alone does not execute the tool: use the explicit retry once, then a replay is refused. Denial is terminal. Real observes the external decision and sends the approval id only on that retry. Slack delivery is **UNVERIFIED (retest outcome C)**; this lab never posts to Slack.

## Close and evidence

Open the run record for the completed run: Mock rows are simulated, Real rows are responses, and unread product logs say `not-logged`. GatewayTrace appears only for an actual gateway exchange; a direct model call is not relabelled. Finish by distinguishing the tested local build from the owner live check that remains before this lab is done.
