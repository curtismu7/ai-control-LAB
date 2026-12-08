# Real proof secret handling and C4 correction spec

**Status:** verification passed; awaiting independent exact-diff approval · **Owner:** curtismu7 · **Tier:** Demo / Tier 2

## Goal
Prevent the disposable Real branch-removal proof from copying private env files or leaving source copies behind. Exercise C4's configured Real path in the same proof now that its owner blocker is resolved.

## Acceptance criteria
1. A whole-lab disposable copy excludes `.env` and every `.env.*` file at every depth except `.env.example`; a post-copy assertion fails if any private env filename is present.
2. Symbolic links are excluded and rejected before mutation, so no write can follow a link outside the disposable copy. Every `aic-remove-*` copy is recursively deleted in `finally`, including when copying, mutation, the probe, log writing or reporting fails; a cleanup error does not replace the original failure.
3. Regression tests use only synthetic env-named fixture files, prove the safety assertion rejects an unsafe copied tree, and prove cleanup after a thrown operation.
4. C4 is no longer marked blocked. Its deletion proof reaches the C4 sentinel using only stubbed PF/gateway calls and `WI_REAL_AGENT_APP=lab-pftoken-full`.
5. `node scripts/prove-real-branches.mjs` reports all 14 branch-removal sentinels, and no `aic-remove-*` directory remains afterward.
6. The scoped change receives an independent exact-diff **READY TO COMMIT** before one separate local commit. Status records distinguish stub verification from a new live check.

## Unhappy paths
- Nested `.env` / `.env.local`: excluded and rejected by the assertion; `.env.example` remains.
- Probe throws unexpectedly: its copy is still removed and the proof exits nonzero.
- Missing C4 settings: names only required settings, with no upstream request or secret values.

## Out of scope
Reading/copying/printing the build `.env`; live tenant, gateway, PF or Slack calls; new credentials; deployment, push or merge; unscoped documentation edits.

## Protected / must not break
The pinned shared kits, tracked owner blockers on C5/C12/C13, Real netguard, existing branch-removal semantics and harmless `.env.example` configuration.

## Verification plan
Run the focused synthetic-copy tests, full `npm run ci:local`, the 14-chapter deletion proof, temporary-prefix absence checks, diff/secret/pin/conformance gates, then independent exact-diff review. Use the documented local fallback because the Air is unreachable.
