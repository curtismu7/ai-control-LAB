# Console + Details preview spec

**Status:** owner-directed Console integration in progress (2026-12-07)  **Owner:** curtismu7

## Goal
Replace ai-control-LAB’s consumer-facing shell with the new shared-kit Console plus the unchanged Agent + Evidence Details page, while preparing canonical prompts and redacted run evidence. The run conversation, Evidence, Story and all approval behavior must remain intact. The owner’s later “change to new consule view” instruction supersedes the earlier Details-only scope.

## Acceptance criteria
1. `web/src/App.jsx` does not import or render `ConsumerViews`; `web/src/site.js` and consumer-only dependencies are removed. A local `ConsoleViews` preview opens on its Console and exposes Show details on the same `AgentRunLayout` and run, with one `ShellBar` and no Classic view.
2. The existing fourteen prompts have one owner: `server/src/chapters/definitions.js`. `GET /api/info` returns those exact texts grouped as **Tool & policy**, **Identity & intent**, **Model protection**, and **Agent deployment & approval**. No prompt text is duplicated in browser-owned content.
3. The selected chapter run supplies only hops the server reported. The evidence endpoint returns those hops with redacted trace and run-record data, plus tokens discovered from the run itself; no token is invented. Mock tokens are tagged `MOCK`; absent tokens produce an explicit empty list. Client secrets and bearer/JWT credential values are never returned.
4. Console + Details consume the grouped server response and run the same fourteen chapter requests. Switching views, revealing steps, reading evidence and using Story keep one mounted agent/run and issue no run POST. Console Trace and Active Tokens read the existing run record; Step only advances the existing reveal controller.
5. C14 retains separate approval, denial, single-use retry, same-run evidence refresh, failure visibility and read-only restoration. Mock and Real reload behavior remains unchanged; Real restoration sends no new run.
6. Every existing Real adapter remains wired. `scripts/prove-real-branches.mjs` proves every Real chapter test fails when its Real branch is removed.

## Unhappy paths
- Before a run or when a run has no tokens: Evidence remains usable and Console-ready data reports an empty hop/token list, never a synthetic event.
- Unknown or arbitrary composer input remains a local no-match response and starts no run.
- Evidence fetch failure, mode mismatch or a missing restored run shows a named error and never falls back to Mock evidence.
- C14 expired, denied, consumed, unauthorized or transport-failed decisions remain terminal and leave earlier exchanges visible.
- A secret-shaped value in run evidence is masked or omitted; a test proves no credential value reaches the prepared browser payload. Details → Tokens receives only each prepared token's redacted `header` and `payload`, attached under a unique property beneath its reported hop's response for the pinned decoder; multiple tokens first seen on one hop remain distinct. Raw Real tokens, ids and other derived metadata are never added. Regressions prove prepared Real claims remain visible there without another run POST, and Real transcript steps stay empty until the matching prepared response replaces them, never exposing a raw run hop.
- Pre-existing, unchanged: a late C14 retry response can replace a newer active run because the completion check uses only the mode/reset generation. Independent review classified this as not introduced by the Console candidate; track it separately by binding completion to the originating run/request and testing a run switch during retry.

## Out of scope
- **PROVISIONAL: local kit preview, publication pending.** The owner-directed preview uses the available local `ConsoleViews` implementation, removes its Classic path and imports Story from `web/src/story` instead of the retired consumer wrapper. No independently designed Console, consumer landing page, Classic view, or `?classic=1`. A normal committed-kit vendor/re-pin remains required before publication.
- Live tenant, gateway, model, Slack or Privilege calls; live validation remains owner-only.
- Changes to vendored Details, Story, trace, observability or token-chain files.
- Push, merge, deployment, container replacement or changes to unrelated fixes.

## Protected / must not break
All fourteen Mock/Real chapter routes and settings, C14 security rules, workspace isolation, Evidence and Story pins, host/write guards, mode honesty, accessibility controls, and existing theme behavior.

## Verification plan
Write behavior regressions first and observe their failure on the unmodified implementation. Run isolated server and web suites with real counts, production build, UI/agent-standard and pin checks, content-pack, conformance, gitleaks, and all fourteen disposable-copy Real deletion proofs. The Air is unreachable, so run one local heavy command at a time with an isolated `HOME` and `STANDALONE_ENV`. Inspect C1 and C14 Details at 1600px and 375px in light and dark, including empty, long-answer, refusal, hold and retry states; save screenshots outside the repo. An independent reviewer receives the exact saved diff and the authoritative handoff. After review, make one explicitly staged local commit and update ai-control status files with evidence and the kit blocker.
