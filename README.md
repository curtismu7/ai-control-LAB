# AI Control review mock

Local, interactive HTML prototype of the 13-chapter PingAir agent demo. **Not the completed lab.** All runs are simulated. No live tenant, model, MCP or source-lab calls. No Docker/proxy/shelf/release/backend/Real implementation in this pass.

## Preview

Requires Python 3:

```
python3 -m http.server 7854 --bind 127.0.0.1 --directory docs
```

Open http://127.0.0.1:7854/. The port is provisional because 7853 was already owned by another session's lab server. Use the hostname path only after the completed lab has an explicitly approved lab-proxy route; this pass does not create one.

Select **Mock · simulated** in the opening mode dialog. Pick C1–C13, choose Send, then inspect Sequence (default), Movie reel, Topology, Tokens or Flow. C1 has full/limited/blocked door controls. C6 toggles AI Guard. C7 edits one detector's action.

## Story

Choose **Story**, then use Next to start. The prompt is sent by the viewer, not silently faked. Back/Next remain manual. **Play for me** pauses on manual interaction, including typing. An existing run is preserved when Story opens; a fresh chapter waits for the viewer to Send. Returning to Demo retains that run. Start over clears it. Story is a local prototype; the completed lab will use the shared Auto Story kit.

## Console resources

Each row's **Open console** opens the known shared console entry plus that chapter's policy context. These are not asserted as exact console deep links. **Go deeper** opens the existing feature lab using a lab-proxy hostname, not loopback. The actual URLs are not health-checked and are never prerequisites for Mock or Story.

Screenshots are intended as locally managed redacted captures, not generated mock screens. The image manifest is ignored by git. With no capture, the UI explicitly says so and describes what to import. See `docs/screenshots/README.md` and `docs/console-links.example.json`.

## Scope and checks

`docs/specs/2026-12-07-review-mock.md` defines this pass. The chapter matrix is `AI-DEMO-Standalone/docs/specs/2026-12-07-ai-control-lab.md`. `docs/shared-ui.css` is the copied canonical palette from AI-DEMO-Standalone on 2026-12-07; the final implementation must vendor the complete required shared components, not just this stylesheet.

No new dependencies or credentials were created. Tests and screenshots remain outside this git repository. Chromium checks are documented after the browser run, not presumed.
