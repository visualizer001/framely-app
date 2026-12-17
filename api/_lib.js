// Shared helpers for Framely's server functions. Secrets live only in Vercel env vars.
export const env = k => process.env[k] || '';
export const RATE_AI = Number(env('AI_CREDITS_PER_SEC') || 15); // credits per second of AI scene
export const FAL_EP = 'fal-ai/ltx-2.3-quality/outpaint';
export const LONG_EP = 'fal-ai/ltx-2.3/reframe'; // used for 21-60 s clips when LONG_VIDEOS=1
export const LONG_ON = env('LONG_VIDEOS') === '1';
export const RATE_LONG = Number(env('AI_LONG_CREDITS_PER_SEC') || 30);
export function send(res, code, body) { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); }
export async function readJson(req) { if (req.body && typeof req.body === 'object') return req.body; let s = ''; for await (const c of req) s += c; try { return JSON.parse(s || '{}'); } catch { return {}; } }
const sbHeaders = () => ({ apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: 'Bearer ' + env('SUPABASE_SERVICE_ROLE_KEY'), 'Content-Type': 'application/json' });
export async function getUser(req) {
  const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!tok) return null;
  const r = await fetch(env('SUPABASE_URL') + '/auth/v1/user', { headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: 'Bearer ' + tok } });
  return r.ok ? r.json() : null;
}
export async function rpc(fn, args) {
  const r = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/' + fn, { method: 'POST', headers: sbHeaders(), body: JSON.stringify(args) });
  const t = await r.text(); if (!r.ok) throw new Error(/not_enough_credits/.test(t) ? 'not_enough_credits' : 'db_error: ' + t.slice(0, 200));
  return t ? JSON.parse(t) : null;
}
export async function db(path, opts = {}) {
  const r = await fetch(env('SUPABASE_URL') + '/rest/v1/' + path, { ...opts, headers: { ...sbHeaders(), Prefer: 'return=representation', ...(opts.headers || {}) } });
  const t = await r.text(); if (!r.ok) throw new Error('db_error: ' + t.slice(0, 200)); return t ? JSON.parse(t) : null;
}
export const falAuth = () => ({ Authorization: 'Key ' + env('FAL_KEY'), 'Content-Type': 'application/json' });
export const isAdmin = u => !!u && !!env('ADMIN_EMAIL') && u.email && u.email.toLowerCase() === env('ADMIN_EMAIL').toLowerCase();
