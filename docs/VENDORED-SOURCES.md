# Vendored kits

All copied source: curtismu7/AI-DEMO-Standalone `shared/` at merged main commit `d493125022b827673e9996a5c4218599873d6319` (includes Auto Story #1092, follow-ups #1098, reviewed kit fixes #1101, and the Agent Run follow-ups #1113), except `shared/agent-run`, which is at merged main commit `5a046ed450c986247ca92b6fcd071186769270fd` (PR #1143 dock layout fix). Story and `standalone-ui.css` remain byte-identical to their `7fe957cb1799d3d7820b40aebede2123ba62fba9` copies. Owner approval in `AI-CONTROL-LAB-STATUS.md` overrides the older handoff exclusion of `shared/story`.

- `shared/story`: the exact web and server files listed in `shared/story/story.sha256` under `web/src/story/` and `server/src/story/`; canonical source pin `web/src/story/story.sha256`, checker `scripts/story-checkPin.mjs`. No prose, procedural tooling, or unrelated source files sit beside the strict Story pin.
- `shared/agent-run`: `web/src/agent-run/` (ConsumerViews needs the Story hook), byte-copied including `agent-run.sha256` from `5a046ed450c986247ca92b6fcd071186769270fd`.
- Required sibling dependencies: `shared/evidence`, `shared/diagram-kit`, `shared/top-menu`, `shared/floating-dialog`, `shared/error-boundary`, and all non-prose `shared/json` files under `web/src/components/` (JsonPane, Json, styles and their pins/tests).
- `shared/standalone-ui.css`: `web/src/standalone-ui.css`.

Copy source files and canonical `.sha256` pins unchanged. Keep the source commit in this provenance document, not in a canonical pin. The integrity test validates all hashes and local bytes and calls the canonical Story pin checker. Do not put procedural files beside the strict Story pin: the checker rejects them.

`npm test` finds a sibling `AI-DEMO-Standalone` clone without an author-specific absolute path. Elsewhere set `AI_CONTROL_SOURCE_REPO` to a readable clone containing the immutable source commit. Optionally set `AI_CONTROL_SOURCE_MAIN` to a reviewed merged-main ref that includes it; the default checks ancestry within the immutable source commit itself, never a movable local `origin/main`. A single remote/archive URL is not sufficient: the verification invokes `git show` locally and makes no network calls.

`shared/recordings` deliberately stays out (B7 is PARKED). Auto Story is now integrated through the lab-owned `server/src/storyRoute.js`; optional wording belongs in the unregistered local `story/captions.md`, never beside the pinned kit.

**Re-vendor record:** Agent Run, including `chatResume.js`, `consumer.test.jsx`, `agent-run.sha256` and its README, plus hop-detail's README are byte copies of `d4931250`. Every lab-owned adapter and stylesheet remains outside kit-named directories. Any canonical follow-up bug must be reported and fixed upstream, not edited here.

## Run evidence kits

`shared/run-observability` and `shared/gateway-trace` were copied byte-for-byte from merged AI-DEMO-Standalone main commit `d493125022b827673e9996a5c4218599873d6319`. The CSS and canonical pin were re-vendored as a pair from `ac99ec397288c6f0dd8f6722774ef456de986fbb` (#1130); the remaining run-observability and all gateway-trace source files are unchanged from `d4931250`. They live in `web/src/run-observability/`, `web/src/gateway-trace/`, `server/src/runObservability.js` and `server/src/gatewayTrace.js`, with their canonical sha256 files. `scripts/run-observability-checkPin.mjs` and `test/run-evidence.test.js` verify local hashes. The lab-owned `server/src/runEvidence.js` and `web/src/RunEvidence.jsx` are adapters, not vendored kit files. `UI-STANDARD-STATUS.md` records the same scoped re-vendor.
