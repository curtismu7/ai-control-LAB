# Vendored Auto Story kit

All copied source: curtismu7/AI-DEMO-Standalone `shared/` at merged main commit `7fe957cb1799d3d7820b40aebede2123ba62fba9` (includes Auto Story #1092, follow-ups #1098, and the reviewed kit fixes #1101). Owner approval in `AI-CONTROL-LAB-STATUS.md` overrides the older handoff exclusion of `shared/story`.

- `shared/story`: the exact web and server files listed in `shared/story/story.sha256` under `web/src/story/` and `server/src/story/`; canonical source pin `web/src/story/story.sha256`, checker `scripts/story-checkPin.mjs`. No prose, procedural tooling, or unrelated source files sit beside the strict Story pin.
- `shared/agent-run`: `web/src/agent-run/` (ConsumerViews needs the Story hook).
- Required sibling dependencies: `shared/evidence`, `shared/diagram-kit`, `shared/top-menu`, `shared/floating-dialog`, `shared/error-boundary`, and all non-prose `shared/json` files under `web/src/components/` (JsonPane, Json, styles and their pins/tests).
- `shared/standalone-ui.css`: `web/src/standalone-ui.css`.

Copy source files and canonical `.sha256` pins unchanged. Keep the source commit in this provenance document, not in a canonical pin. The integrity test validates all hashes and local bytes and calls the canonical Story pin checker. Do not put procedural files beside the strict Story pin: the checker rejects them.

`npm test` finds a sibling `AI-DEMO-Standalone` clone without an author-specific absolute path. Elsewhere set `AI_CONTROL_SOURCE_REPO` to a readable clone containing the immutable source commit. Optionally set `AI_CONTROL_SOURCE_MAIN` to a reviewed merged-main ref that includes it; the default checks ancestry within the immutable source commit itself, never a movable local `origin/main`. A single remote/archive URL is not sufficient: the verification invokes `git show` locally and makes no network calls.

`shared/recordings` deliberately stays out (#1084 is not vendored). No Story route or `web/captions.md` is added until the application's 13-chapter data and React scaffold exist.

**Re-vendor plan:** take a fresh merged AI-DEMO-Standalone main kit during web integration; #1098 is already included here, so that follow-up is not outstanding. Re-run every pin/integrity test at that time. Any canonical follow-up bug must be reported and fixed upstream, not edited here.

This vendor step does not wire Auto Story into the prototype, replace its existing HTML Story, prove browser behavior, or run any Real features. It supplies immutable dependencies for the separate full implementation.
