const base = process.argv[2] || 'http://127.0.0.1:7854';
try { const r = await fetch(`${base}/api/health`); const data = await r.json(); if (!r.ok || data.schema !== 'demo-health/1') throw new Error('Invalid health schema'); console.log('ai-control-LAB is ready.'); } catch (e) { console.error(`ai-control-LAB is not reachable: ${e.message}`); process.exitCode = 1; }
