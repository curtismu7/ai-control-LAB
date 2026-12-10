# Step 3 — Real transport verification

Date: 2026-12-07. Local verification only: no tenant, credential or live-door operation was performed.

## Fresh results

```text
node --test --test-reporter=spec test/*.test.js
126 tests; 126 pass; 0 fail; 0 skipped; 2 suites; 5050.135584 ms
(37 tests in real-chapters.test.js, including one configured-Real and one
live_not_configured check per chapter.)

T=$(mktemp -d); HOME=$T STANDALONE_ENV=$T/none.env NODE_ENV=test node scripts/prove-real-branches.mjs
C1, C2, C3, C4, C5, C6, C7, C8, C9, C10, C11, C12, C13: PROVED FAIL
13/13 removed branches produced the required failure.
Report: $TMPDIR/ai-control-real-branch-removal.json; one log per chapter.

npm run build
23 modules transformed; exit 0; built in 114 ms
```

The MacBook Air was unavailable (`ssh: connect to host curtiss-macbook-air.local port 22: Operation timed out`). These small checks therefore ran locally with the existing dependencies, not on the Air.

## How deletion is proven

For each chapter, `prove-real-branches.mjs` copies the repository outside the repo, excluding `node_modules`, `.git`, `dist`, symbolic links and private `.env`/`.env.*` files (only exact `.env.example` is retained). It rejects unsafe copies and always removes each temporary directory. It replaces only that chapter's direct `switch` dispatch line with a `branch_removed_<id>` sentinel. `test/real-branch-probe.mjs` runs the copied implementation with all configured upstream calls replaced by a function which throws if called. It asserts the exact deletion code and message. There is no live network call.

C5, C12 and C13 were deliberately blocked in the real application at this step (C13 later gained a read-only shadow-AI policy read). Only their disposable mutation copies bypass that guard to reach the removed dispatch line; the probe supplies private synthetic stub settings so the guard is the only bypass. The tracked source and its normal suite have no such environment bypass. C4 uses the existing `lab-pftoken-full` selection with synthetic PF/gateway calls.

The proof is about the branch-deletion sentinel, not a claim that blocked chapters work with Real infrastructure. No upstream call can occur after removal: the probe explicitly rejects such a call.

## Evidence and safety boundaries

- Source-specific wire adapters use 15-second aborts, bounded responses (256 KiB), JSON/SSE parsing, HTTPS URLs (HTTP only on loopback), no redirects and a single attempt.
- Secret/token/session values are either removed or retained only inside server-side closures. C1 shows only a shortened session ID. C2/C3/C4 keep minted tokens out of returned evidence. C3 masks AWS-account-shaped numbers and exposes no invented actor claim.
- C2 requires a named policy refusal and a successful CountTool control for its Cedar conclusion; fail-open is reported rather than labelled PERMIT.
- C6 requires HTTP 400 plus `error.code === "content_blocked"`. Guard-off is only a non-secret configuration read, not an unguarded model call. C7 only reads and projects named AI Guard settings; detector editing remains Mock-only.
- C10 only identifies a cache hit/miss from a supported explicit header, not matching text or latency. C11 uses the sourced `/chat/completions` format and explicitly does not claim an observed localhost:9193 bridge hop.
- Unknown HTTP responses are recorded without invented guard, budget, cache, intent or identity-enforcement reasons.
- `/server/src/vendor/README.md` is byte-identical to canonical `shared/hop-detail/README.md` at `7fe957cb`. `server/src/evidence/lanes.js` is an evidence-lane lookup copy only, with its import suffix fixed to `./safeText.js`; it is **not** represented as a canonical kit copy. Step 4 uses the canonical web evidence copy.

## Live verification still required

The local step is complete, not the overall lab. Owner-only `gw-policy-check.sh` and live Real checks remain pending. The owner separately reported C4's matching PF token audience and tools/list 200; local proof remains stub-only. C5 needs enforced out-of-intent enforcement with a named door/key. C6-off needs observed non-secret Disabled/AI Guard configuration evidence to permit its console observation conclusion. C12 and C13 need owner-defined read-only console inventory operations. The separate C11 localhost sidecar hop claim remains unverified.
