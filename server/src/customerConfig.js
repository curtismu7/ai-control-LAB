import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULTS = { 'cast.brand': 'PingAir', 'cast.assistant': 'Personal travel assistant', 'cast.passenger': 'Alex Morgan' };
const FIELDS = { brand: 'cast.brand', assistant: 'cast.assistant', passenger: 'cast.passenger' };
const clean = (value) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 60) : '';
// Optional customer.config.json changes story words only, never hosts, policies or object names.
export function loadCustomerConfig(file = fileURLToPath(new URL('../../customer.config.json', import.meta.url))) {
  const cast = { ...DEFAULTS };
  try {
    const input = JSON.parse(readFileSync(file, 'utf8'));
    for (const [name, key] of Object.entries(FIELDS)) {
      const value = clean(input?.cast?.[name]);
      if (value && !/[<>@:/\\]/.test(value)) cast[key] = value;
    }
  } catch { /* Missing, invalid or unreadable optional branding uses fictional defaults. */ }
  return cast;
}
export function fillCast(value, cast) {
  if (typeof value === 'string') {
    let out = ''; let at = 0;
    while (at < value.length) {
      const start = value.indexOf('{{cast.', at);
      if (start < 0) { out += value.slice(at); break; }
      const end = value.indexOf('}}', start + 7);
      if (end < 0) { out += value.slice(at); break; }
      const key = value.slice(start + 2, end);
      out += value.slice(at, start) + (/^cast\.[A-Za-z0-9]+$/.test(key) && Object.hasOwn(cast, key) ? cast[key] : value.slice(start, end + 2));
      at = end + 2;
    }
    return out;
  }
  if (Array.isArray(value)) return value.map((item) => fillCast(item, cast));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillCast(item, cast)]));
  return value;
}
