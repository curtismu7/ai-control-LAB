# AI Control build: steps 1–5

**Tier 2 · Owner: curtismu7 · 2026-12-07**

## What and for whom

A local Demo-tier standalone for SEs: **AI Control (formerly PingOne Privilege)** in one PingAir travel-assistant conversation. The consumer site is the landing page; one agent moves into a corner panel, a full-page chat and Agent + Evidence details. All 13 chapters are available offline. Real calls are owner-run; this build only wires and tests them against loopback stubs.

The static HTML review mock is visual/reference data, not the application. The shared `ConsumerViews` kit and its exact five evidence views are mandatory. `shared/recordings` is excluded (B7 parked).

## Acceptance criteria

1. One branch, `feat/ai-control-build`, contains both supplied kit commits and the unchanged canonical kit at `7fe957cb`, verified against current AI-DEMO-Standalone main.
2. The recognize-LAB-derived scaffold has a new AI Control identity, host/write guards, a loopback-only server, `demo-health/1` and a Mock default with no `.env`.
3. C1–C13 each return ordered, redacted hops with the required Mock outcome. C1 covers full/limited/blocked; C6 covers guard on/off; C7 preserves other detector actions when one is changed. Unknown chapters, malformed/hostile/10 kB input, timeouts, refusals and concurrent Real runs have named outcomes.
4. Every Real chapter has an independent loopback-stub test asserting its request target and a branch-removal mutation. Missing settings return `live_not_configured` with names only. Netguard opens only selected Real hosts for that run.
5. `App.jsx` renders one `<AgentColumn>` through `<ConsumerViews>`. Site buttons use verbatim prompts from `site.js`; chat resumes across reloads; Story waits for confirmed `/api/info` mode. Sequence, Movie reel, Topology, Tokens and Flow all read the same run. Run record remains off by default. The details/inspect launcher is a compact button, not a wide panel.
6. Each step has tests, a commit and dated status evidence. Steps 4–5 include desktop/mobile browser screenshots, integration artifacts and an independent review of the exact diff.

## Unhappy paths

- No Real action repeats automatically, queues another Real turn or leaks a secret in a response, error, log or screenshot.
- Missing owner objects are recorded as `BLOCKED: owner, Real needs <object>` and never created.
- A failed upstream is a structured JSON refusal, never an HTML parsing failure or silent blank screen.
- Story never starts before confirmed mode data and cannot silently change Real to Mock. Saved Story in Real clears Story while preserving Real.
- Restoring held/interrupted/Real turns cannot cause a new run.
- Vendored drift fails its integrity test and is never patched locally.

## Out of scope in steps 1–5

GitHub repository/PR creation, push, merge, proxy/shelf registration, deployment, release, live tenant operations, doorway/key/credential creation, local console screenshot fabrication, and shared recordings. Owner live Real verification remains necessary after step 5; the lab will not be marked done here.
