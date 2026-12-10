# Real API guide spec

**Status:** draft **Owner:** curtismu7 **Tier:** 2

## Goal
Replace the Console's two generic API-guide entries with four concise, source-tested examples of requests the Real chapter adapters actually make.

## Acceptance criteria
1. `CONSOLE_INTRO.apis` has four entries: C1 MCP, C4 workload identity, C14 hold, and C14 explicit retry.
2. Each has one description and one example request; each example uses only exact adapter methods, paths and parameter names, `.example` hosts and placeholders rather than secrets.
3. C1 shows initialize → tools/list → discovered `book-trip` with `{ name, arguments: {} }`, including the initialization notification and Bearer/session headers where relevant.
4. C4 shows the default PingFederate `POST /as/token.oauth2` form and its `tools/list` discovery; document the audience parameter selection without implying only one configuration is valid.
5. C14 shows `SearchIndexTool` with `index: "itineraries", id: "ZRH-204"`, and the explicit retry's `x-procyon-approval-id` rather than the old local approval endpoint.
6. Failing-first Node tests compare guide strings with requests captured from the stubbed Real adapters. A guide-only or adapter drift fails the test.
7. Production Chromium opens the guide at 1600×1000 and 375×812 in light and dark; screenshots and text/geometry are inspected.
8. Full `ci:local`, checker, Gitleaks and exact-diff independent review pass before a new local commit. No push or deployment for this lab.

## Unhappy paths
- Dynamic C1 tool names are not hard-coded in the adapter; the guide labels `book-trip` as its supplied example discovered name, not a universal schema.
- C14 remains pending without approval; the guide does not imply the lab calls Slack or executes while held. One retry does not mean repeatable.
- No example includes a real gateway, tenant identifier, token, credential or client-secret value.
- Long wrapped examples must remain readable without horizontal document overflow.

## Out of scope
All vendored files, kit layout/CSS, server behavior, Real configuration, credentials, deployment, live traffic, other chapters and the checker branch/PR.

## Protected / must not break
Current run/hold/Reset behavior, API evidence and exact C4/C14 retry mechanics. Do not add calls merely to make the guide appear functional.

## Verification plan
Derive guide expectations from stubbed adapter calls in lab Node tests, prove the tests fail against the old generic guide, run Air-first heavy gates with documented local fallback if required, inspect the four production-browser cells and commit only the exact independently reviewed lab-owned diff.
