# AI Control Auto Story kit vendor spec

**Status:** agreed — owner override 2026-12-07, recorded in `AI-CONTROL-LAB-STATUS.md` and `2026-12-07-ai-control-lab.md`. **Owner:** curtismu7.

## Goal
Supply the completed AI Control lab with the canonical Auto Story and required Agent/Evidence kit from one merged AI-DEMO-Standalone commit, without editing shared code or enabling recording.

## Acceptance criteria
1. Vendor `shared/story`'s exact documented web/server files, its required `shared/agent-run`, sibling UI dependencies, and the shared palette from AI-DEMO-Standalone `main` at or after `14737dfe`, including the merged #1098 and #1101 follow-ups. Record source commit `7fe957cb1799d3d7820b40aebede2123ba62fba9` in `docs/VENDORED-SOURCES.md`; keep canonical pin bytes unchanged.
2. The Story pin covers the exact documented web/server files. Its byte-identical checker rejects missing, modified, extra, and path-escaping files. A test validates every source hash and source equality.
3. Prompt selection and Real-hold fixtures prove the intended shared behavior: no network or live credentials. No `shared/recordings` files are copied.
4. `node --test test/*.test.js` passes. A source mutation makes the integrity test fail and restoring it makes the test pass.
5. An independent reviewer receives the actual diff, this spec, the approved handoff, and canonical vendor contract.

## Unhappy paths
- Missing or modified vendored files fail the source-equality test rather than silently drifting.
- Existing HTML mock files remain unchanged: no React scaffold is available to execute this kit yet, so browser behavior, full builds, chapter runs, and Real wiring are explicitly not part of this pass.
- A shared-kit defect is reported, never edited in a vendored copy.

## Out of scope
Wiring Story into the React app, the 13 chapters, Mock/Real run wiring, the prototype Story replacement, recordings, credentials, tenant objects, a remote repository, PRs, merges, publication, or the other four sweep labs.

## Protected / must not break
The original review-mock HTML and its manual Story remain unchanged in this vendor-only pass. Never use live Real calls or patch canonical kit files locally.

## Verification plan
Run the server-side fixture and integrity tests locally with no secrets. Verify a mutation fails and restoration passes. Compare every source file with Git `origin/main`; run the Story pin checker; save the exact diff in `$TMPDIR` for independent review. Browser checks wait for the React scaffold (track as a separate step, not an override waiver).
