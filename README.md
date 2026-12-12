# ai-control-LAB

**Tier: Demo**

Layout forked from recognize-LAB. Local Docker standalone: AI Control features in one PingAir personal travel-assistant conversation. Fourteen named chapters, Mock-first and offline by default, with Sequence, Movie reel, Topology, Tokens and Flow views of the same synthetic run.

**Status:** local build, not owner-verified in Real. The retired static reference mock (`docs/index.html`, `docs/ui-mock.css`, `docs/shared-ui.css` and `docs/ui-mock.js`) was not referenced by the production application and has been removed. `web/src/standalone-ui.css` owns the runtime foundation.

## Run

Requires Node 26+ and npm. No `.env` is needed for Mock.

```sh
npm ci
npm run build
npm start
```

Open `http://127.0.0.1:7854` for local engineering checks. Once owner-registered, colleagues use `https://local.ping-devops.com:8443/ai-control/` through the lab-proxy.

```sh
npm run dev     # web dev server; run the API separately on port 7855
npm test
npm run build
npm run doctor
```

## Docker

```sh
docker compose up --build
curl http://127.0.0.1:7854/api/health
npm run doctor -- http://127.0.0.1:7854
npm run reset -- http://127.0.0.1:7854
```

The image runs as the non-root `node` user. Compose makes the filesystem read-only, publishes `127.0.0.1:7854` only and drops Linux capabilities. To customize Story cast names in Docker, copy `customer.config.example.json` to `customer.config.json` beside the compose file and start with `CUSTOMER_CONFIG=./customer.config.json docker compose up --build`; Compose mounts that local file read-only. Without `CUSTOMER_CONFIG`, Compose mounts `/dev/null` and the optional reader safely uses its fictional defaults. The private config is never copied into the image. The container has a health check and no `.env` means Mock. `docker compose down` stops this lab only. No proxy route or Shelf registration is included; `docs/shelf-entry.json` is an unregistered draft.

## Interface and presentation

The app opens on Agent Console: grouped preset prompts, the personal-agent Chat, run-reported Trace and redacted Active Tokens. Show details opens the same conversation with Sequence (default), Movie reel, Topology, Tokens and Flow, plus the kit's single grouped prompt drop-down; a selection fills the composer and sends once. Run record is off until selected. C1 reports its three-door comparison as MIXED, with each door's permit/refusal evidence preserved. The top-menu Reset is the kit's Start over action on both destinations, including the phone sheet. There is no consumer landing or Classic view. C1 compares doors, C6 has the guard warning and C7 has Mock detector controls. The Reset button and `npm run reset` clear the displayed run; Presenter and Talk track controls are in the top menu.

Story is generated from the lab's data and works only after `/api/info` confirms Mock. Play, Pause, Resume and manual takeover are supported; Story never replays a saved Real run. Optional `customer.config.json`, copied from `customer.config.example.json`, supplies only the allowed `{{cast.*}}` story names. The talk track is `docs/talk-track.md`; the Learning Hub pack is `content-pack.json` (`npm run content-pack` validates it).

## Chapters and Real objects

| Chapter | Source lab | Real object or observation |
|---|---|---|
| C1 MCP doors | privilege-gateway-client | `lab-aicontrol-full`, `lab-aicontrol-limited`, `lab-aicontrol-blocked` |
| C2 Cedar | cedar-in-privilege | Existing `lab-pftoken-full` and its Active health-tool block gate |
| C3 A2A with AWS | privilege-a2a-anthropic-demo | Existing named `aws-agent-*` door in the owner's source Real config |
| C4 Federated identity | workload-identity | Existing `lab-pftoken-full` and its PFtoken NonHumanIdentity via `WI_REAL_*` |
| C5 Intent | intent-console-lab | The purpose gate on `lab-banking-full`: `lab-banking-purpose-key` is served a read-only call and refused a payroll call as outside its declared purpose (a declared purpose, not an intent signal) |
| C6 AI Guard | ai-guard-demo | `lab-meridian-llm-guarded-key` / `lab-meridian-llm-key` and non-secret configuration observation |
| C7 Content Protection | data-protection | Non-secret AI Guard settings on `lab-meridian-llm-guarded-key` |
| C8 LLM protection | privilege-model-armor | `lab-model-armor-llm-key` |
| C9 Model access limits | privilege-rate-limit | `lab-meridian-llm-limited-key` |
| C10 Semantic cache | privilege-semantic-cache | `lab-semantic-cache-llm-key` |
| C11 Sidecar | ai-guard-sidecar | `lab-polaris-llm-key`; localhost bridge/9193 evidence remains UNVERIFIED |
| C12 Self-hosted | agent-privilege-guide | Owner-defined read-only gateway inventory and locality evidence |
| C13 Personal Agents | personal-agents | Read-only list of the tenant’s shadow-AI policies (rules, not a list of agents discovered on a laptop) |
| C14 Slack HITL | ai-policies | Existing `opensearch-hitl2`, `lab-opensearch-hitl-key` and `lab-opensearch-hitl-hold`; no tenant changes or Slack posting |

The exact setting names are in `.env.example`. In Docker, for a console served by the desktop app on this Mac, set `PRIV_CONSOLE_HOST` to the host name in `PRIV_LOG_CONSOLE_URL` and `PRIV_CONSOLE_CA_FILE` to a PEM file with the tenant's TenantRoot certificate, and keep the desktop app signed in. The Console UI sends only the chapter's own settings (`door` for C1, `ai_guard` for C6, `account_number_action` for C7, otherwise `{}`). C14 sends `approvalId` only on its explicit retry; Mock local decisions are terminal, and Real decisions occur only in Privilege. Privilege Slack delivery remains **UNVERIFIED (retest outcome C)**; the lab never posts to Slack. Owner-created `lab-aicontrol-key`, `lab-aicontrol-full-permit`, `lab-aicontrol-limited-permit` and `lab-aicontrol-key-grant` dependencies are not verified by this build.

## Real safety

Real never falls back to Mock. Each chapter reads only its named settings, uses a short timeout, redacts tokens and secrets, and returns a live refusal without another attempt. C12 records a missing owner operation. This build tests all Real branches against local HTTP stubs only. Live verification is owner-only and must include `gw-policy-check.sh` for `lab-aicontrol-full`, `lab-aicontrol-limited`, `lab-aicontrol-blocked` and `lab-pftoken-full`.

See `docs/VENDORED-SOURCES.md` for exact kit provenance and `docs/STEP-3-REAL.md` for the 37 stubbed Real tests and the 14 branch-removal proofs. `shared/recordings` and B7 are PARKED and not included. The local build is not done: the owner must run the fourteen live checks, verify gateway policies and either resolve or waive the named C5, C6-off, C11, C12 and C13 dependencies. C4's PF token audience and tools/list 200 were separately observed by the owner; local verification remains stub-only.

## Third-party notice

This lab includes `elkjs` 0.12.2 ([Eclipse Layout Kernel](https://github.com/kieler/elkjs/tree/0.12.2)), used unmodified under the [Eclipse Public License 2.0](https://www.eclipse.org/legal/epl-2.0/).
