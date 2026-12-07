# Local console screenshot fallback

The finished app will offer **Open console** and **View screenshot** independently for each chapter. A screenshot is an outage fallback, not a health check or a live run.

## Add a local capture (owner-reviewed)

1. Create the ignored directory `docs/console-assets/`.
2. Capture the relevant Privilege screen. Redact internal hostnames, tenant and client IDs, real names, keys, tokens, emails and other tenant data before using it in a demo. Crop where possible.
3. Save a PNG with the filename in `docs/console-links.example.json`.
4. Copy that file to the ignored `docs/console-links.local.json`, retaining its URL overrides if any.
5. Change `reviewed` to `true` only after another person has reviewed the redaction. Unreviewed images are marked in the viewer.
6. Reload the local mock and use View screenshot. No capture is tracked by git.

The local manifest can also add `url` per chapter when an exact console deep link is known. The base `/ui/` console link is deliberately not described as a deep link.

No console screenshot belongs in `captions.md` or a public repository, per the shared Story contract. Story uses the app's live evidence; a presenter may separately open a reviewed local capture as backup.
