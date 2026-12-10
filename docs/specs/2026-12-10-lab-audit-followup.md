# Lab-owned UI audit follow-up spec

**Status:** implementation and verification in progress  **Owner:** curtismu7

**Scope reconciliation after exact-diff review (2026-12-10):** L1's independent-comparison rule applies to C1's per-door Mock and Real results, not every chapter with separate success and refusal evidence: C2/C5/C8 remain truthful terminal request outcomes. L3 covers the explicitly enumerated two display-string replacements in the neutral graph and API guide. The pinned Evidence actor table and Auto Story vocabulary have no lightweight per-lab label adapter (`EvidenceColumn.viewContent` replaces whole views, not labels); their kit-wide "Privilege gateway"/"Gateway" wording is an unfinished kit correction, not permission to edit protected kit bytes or replace Evidence views.

## Goal
Correct the six approved lab-owned findings at `8a1cf74` without changing pinned kits. Preserve actual per-operation evidence while making each run's overall outcome, wording and controls consistent across Console and Details.

## Acceptance criteria
1. **L1:** C1's independent full/limited/blocked comparison has one honest MIXED overall decision whenever its observed doors both permit and refuse operations, never PERMIT/ALLOWED or an overall DENY. Chat outcome/governance, Details decision and Sequence preserve that comparison and each door's operation evidence; terminal single-request runs such as C2/C5/C8 retain their original denial meaning. Mock and Real-stub regressions fail at the base commit.
2. **L2:** Details uses the kit prompt drop-down, not 14 lab-created chips. A pick fills the composer and sends exactly once, as in Console. Regression and production-browser checks prove both destinations.
3. **L3:** the neutral actor label `PingOne Privilege` becomes `AI Control identity`, and the API-guide example `Agent → Privilege MCP gateway → SearchIndexTool` becomes `Agent → AI Control gateway → SearchIndexTool`; identity and gateway remain roles of one product. No door, key, policy, route, identifier, `.env` setting or vendored byte changes. Completed Evidence/Story kit vocabulary remains separately reported, not silently claimed renamed.
4. **L4:** remove lab `!important` in `web/src/app.css`. Trace `docs/ui-mock.css` and `docs/shared-ui.css`; delete only unreferenced reference files or exclude them from checked CSS with a documented runtime use. Verify lab-owned CSS without changing pinned CSS. **Post-baseline toolchain limitation:** global `check-css.sh` has no pinned-kit exclusion and still reports seven colour-literal, seven media-query and three `!important` findings in canonical Console/Evidence/TopMenu CSS, outside this correction and protected by provenance checks.
5. **L5:** locate the kit Start over control in Details at 1600 and expose the supplied `layoutProps.onStartOver` through the kit-supported adapter path. Verify its behavior at desktop and phone without replacing kit UI.
6. **L6:** repair the lab Vitest/jsdom setup or give an explicitly justified test-selection exclusion; never modify canonical `diagramsFive.test.jsx`. Full `ci:local` exits 0; the chosen configuration has a regression check.
7. Full server/web/build/content/UI gates run Air-first, with local fallback only on documented exit 3 or credential/Git limitations. Production Chromium checks 1600×1000, 1280×800 and 375×812 in light/dark cover C1, C6, C14 Approve/Deny/Retry, Details and back, with inspected screenshots. Independent exact-diff review precedes explicitly staged local commit(s). No amend or attribution.

## Unhappy paths
- Refusal plus successful operation stays mixed after restore, view switching and reveal completion.
- Denied or held C14 never becomes permitted merely because earlier checks succeeded.
- A prompt picker repeated pick never duplicates a send; pending work and Start over remain single operations.
- Reset and post-decision consent preserve privileged prompts and truthful evidence; no automatic Real replay.
- Empty/no-match transcript has no fabricated run verdict.
- Phantom test exclusions and modified canonical hashes fail provenance checks.

## Out of scope
Kit source/CSS/layout repairs; re-vendoring; live tenant/gateway/Slack calls; Privilege object or `.env` names; credentials; push, merge, publication or deployment.

## Protected
`web/src/agent-run`, evidence, top-menu, diagram-kit and strict Story files; PingAir graph route semantics; C14 single-use approval/Retry guards; Mock/Real separation; raw/evidenced decision data; source provenance.

## Verification plan
Write failing-first lab tests for outcome derivation and Details wiring, implement minimal adapters/configuration, inspect real-browser semantics and screenshots at all six cells, then full gate/secrets/provenance/conformance. Freeze exact diff for independent read-only review and reconcile each finding. Update lab/fleet status, commit locally, confirm committed bytes and stop owned servers by PID.
