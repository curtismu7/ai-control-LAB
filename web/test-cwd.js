// Vendored agent-run tests read paths relative to the web directory, while
// npm test starts from the repository root. Forked Vitest workers permit chdir.
import { join } from 'node:path';
// The kit's own provenance assertion expects its canonical src -> shared layout.
// Only the explicit source-repo opt-in redirects those reads; normal lab tests
// retain local sources so they cannot accidentally verify unrelated checkout files.
if (process.env.AI_CONTROL_SOURCE_REPO && process.env.AI_CONTROL_KIT_CWD === '1') {
  process.chdir(join(process.env.AI_CONTROL_SOURCE_REPO, 'agent-ui-mocks/web'));
} else if (!process.cwd().endsWith('/web')) process.chdir(join(process.cwd(), 'web'));
