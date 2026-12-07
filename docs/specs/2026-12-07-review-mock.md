# AI Control review mock: resilient chapter demos and Story (2026-12-07)

**Audience:** owner review, then colleagues.
**Scope of this pass:** interactive HTML mock only. No live tenant, LLM, MCP, source-lab or console calls. It is not the completed Tier 2 lab.

## Goal

One PingAir chat tells the approved 13-chapter AI Control story. A presenter can run the mock, open the relevant Privilege console page, or show a locally stored, redacted screenshot if that console is unavailable. Story guides the same chat and evidence rather than becoming a separate slide deck.

## Acceptance criteria

1. Use the shared light/dark palette, shared Montserrat/IBM Plex Mono variables with local system fallbacks (no remote font requests), one-row dark PingAir header, neutral selected controls, red only for Send/denial, the Agent column at left and five-view Evidence column at right. The five are Sequence, Movie reel, Topology, Tokens and Flow.
2. C1-C13 match `AI-DEMO-Standalone/docs/specs/2026-12-07-ai-control-lab.md`. C2 is Cedar, C3 is A2A with AWS, C4 is federated identity, C5 is Intent, C6 is AI Guard, C7 is Content Protection, C8 is LLM protection, C9 is model limits, C10 is semantic cache, C11 is the Polaris sidecar, C12 is self-hosted, C13 is Personal Agents.
3. Each chapter has a working console link, a screenshot action and the source lab's Go deeper link. Screenshots are explicitly local/uncommitted; a missing image shows a useful import instruction rather than a broken image or a simulated console passed off as a real capture.
4. The C11 trace names the Polaris bridge and model; C8/C9/C10 distinguish the LLM key's configured model from Polaris where appropriate. The mock does not claim to have invoked Polaris.
5. A Demo | Story control defaults to Demo. Story includes a labelled simulated opening, an actual chapter prompt, viewer-driven Next/Back, and optional Play/Pause. Steps focus the real chapter prompt, chat response, evidence gates and fallback actions. Escape exits without losing the run. Next/Back have no timers. Play stops on manual interaction.
6. C6 shows Enable AI Guard and the exact disabled warning from the spec. C7 has an editable detector action with Warn/log, Redact and Block outcomes that visibly differ.
7. Browser-check desktop at 1600px and phone at 375px, light and dark, Story, missing screenshot, all chapter prompts, and console errors/overflow. Review the screenshots.

## Unhappy paths

- Privilege down: all Mock and Story actions remain available. Open console is never framed as health-checked. Screenshot opens locally with no network dependency.
- Screenshot not supplied: a labelled empty state says what to capture and which entry to add to `console-links.local.json`.
- Source lab down: Go deeper is a separate action; it does not block the PingAir run or console screenshot.
- Story interrupted: Back/Next stop Play; Escape restores Demo and the run stays in place. Manual prompt entry stops Play.
- Story has no finished run: the prompt step pre-fills a question and waits for Send. Play never skips past a running answer.
- Missing local screenshots never become tracked files. No internal hostname, tenant id, key or customer identity is placed in captions or a committed image.

## Out of scope

Real mode, backend, tenant changes, screenshot capture, publication of console media, remote repo, proxy route, shelf registration, Docker work or merging. A full implementation vendors Auto Story from `shared/story` after the handoff's follow-ups merge; this HTML prototype demonstrates the flow only and does not modify vendored shared code.

## Open implementation constraint

`AI-DEMO-Standalone` will not track console captures. The finished lab will allow a local, gitignored asset directory plus a local URL manifest; the app will display capture status and redaction review metadata without claiming unreviewed screenshots are public-safe.
