# ai-control-LAB

Layout forked from recognize-LAB. Local Docker standalone: AI Control features in one PingAir personal travel-assistant conversation. Thirteen named chapters, Mock-first and offline by default, with Sequence, Movie reel, Topology, Tokens and Flow views of the same synthetic run.

**Status:** local build, not owner-verified in Real. `docs/ui-mock.html` is reference material, not the application.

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

## Real safety

Real never falls back to Mock. Each chapter reads only its named settings, uses a short timeout, redacts tokens and secrets, and returns a live refusal without another attempt. C5, C12 and C13 record missing owner operations. This build tests all Real branches against local HTTP stubs only. Live verification is owner-only and must include `gw-policy-check.sh` for `lab-aicontrol-full`, `lab-aicontrol-limited`, `lab-aicontrol-blocked` and `lab-pftoken-full`.

See `docs/VENDORED-SOURCES.md` for exact kit provenance. `shared/recordings` and B7 are not included.
