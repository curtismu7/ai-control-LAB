# ai-control-LAB

Demo-tier local standalone: fourteen AI Control features in one Console-first PingAir conversation. Port 7854; provisional proxy `https://local.ping-devops.com:8443/ai-control/`.

- Node 26; `npm ci`; `npm test`; `npm run build`; `npm run doctor`. The Air was unreachable during this build, so test commands ran locally with isolated `HOME` and `STANDALONE_ENV`.
- Agent work stays Mock or locally stubbed. Never call a live tenant, create or change a Privilege object, or print credentials/tokens. Live Real and `gw-policy-check.sh` are owner-only.
- `server/src/chapters/definitions.js` owns the 14 prompts, source-lab names, object names and setting names. C1 sends only `door`; C6 only `ai_guard`; C7 only `account_number_action`; other chapters send `{}` from the UI. C14 sends `approvalId` only on its explicit single-use retry.
- `web/src/App.jsx` renders one agent element through the vendored `agent-run/ConsoleViews`: Console and Agent + Evidence share the same run. There is no consumer landing or Classic view. Sequence is the Evidence default; Run record starts off. Story is Mock-only after `/api/info` confirms the mode. Never automatically replay a Real turn or change mode.
- `server/src/runEvidence.js` and `web/src/RunEvidence.jsx` are lab-owned adapters. They must not relabel direct model calls as gateway exchanges. Mock layer rows are simulated; Real rows are responses; unread product logs are `not-logged`.
- Files under `web/src/story`, `server/src/story`, `web/src/agent-run`, `web/src/gateway-trace` and `web/src/run-observability` and their shared dependencies are vendored. Never edit them in this repo; fix upstream and re-vendor. Provenance is in `docs/VENDORED-SOURCES.md`; run the pin tests after any re-vendor.
- `story/captions.md` may hold optional Auto Story words-only overrides. Never author its hop order or triggers. Optional `customer.config.json` supplies only the `{{cast.*}}` names permitted by `server/src/customerConfig.js`; it never changes hosts, prompts, policies or object names.
- Docker is OrbStack only. Publish `127.0.0.1:7854`; the service is non-root, read-only and loopback-published. Mock needs no `.env`. Real settings live only in this lab's own `.env`.
- No GitHub repo creation, push, shelf registration, proxy route, submodule, release or merge without explicit owner approval.

## Never-repeat lessons
- A truthy MCP `result` is not success: validate the matching JSON-RPC 2.0 response envelope and operation-specific result before claiming execution; a generic success helper must not silently become another chapter's contract.
