import { createApp, PORT } from './app.js';
const port = Number(process.env.PORT || PORT);
const all = process.env.BIND_ALL === '1';
// Docker-only wide bind: the guarded instance checks the published Host and same-origin writes.
createApp().listen(port, all ? undefined : '127.0.0.1', () => console.log(`ai-control-LAB listening on http://${all ? '0.0.0.0' : '127.0.0.1'}:${port}`));
