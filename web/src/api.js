const newId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;

export async function request(path, options = {}) {
  const headers = new Headers(options.headers);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  if (options.body) headers.set('Content-Type', 'application/json');
  try {
    const key = 'ai-control.workspace';
    let workspace = sessionStorage.getItem(key);
    if (!workspace) { workspace = newId(); sessionStorage.setItem(key, workspace); }
    headers.set('X-Workspace-Id', workspace);
  } catch { /* the server provides an in-memory fallback for an unavailable session store */ }
  const response = await fetch(path, { ...options, headers });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message || data.error || `The lab returned HTTP ${response.status}.`), { code: data.error, reason: data.reason, run: data.run, status: response.status });
  return data;
}

export const post = (path, body = {}) => request(path, { method: 'POST', body: JSON.stringify(body) });
