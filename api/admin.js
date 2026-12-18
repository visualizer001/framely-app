import { send, readJson, getUser, rpc, db, isAdmin, env } from './_lib.js';
// Owner-only actions for Framely HQ. Allowed only for the ADMIN_EMAIL account.
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  const user = await getUser(req);
  if (!isAdmin(user)) return send(res, 403, { error: 'Owner only.' });
  const b = await readJson(req);
  try {
    if (b.action === 'fal_balance') { // the owner's real fal.ai credit balance (needs a key with billing read access)
      const key = env('FAL_ADMIN_KEY') || env('FAL_KEY');
      const r = await fetch('https://api.fal.ai/v1/account/billing?expand=credits', { headers: { Authorization: 'Key ' + key } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return send(res, 200, { owner: true, username: '', balance: null, note: (j.error && j.error.message) || ('fal said ' + r.status) });
      return send(res, 200, { owner: true, username: j.username || '', balance: j.credits ? Number(j.credits.current_balance) : null, currency: j.credits && j.credits.currency });
    }
    if (b.action === 'users') {
      const users = await db('profiles?select=id,email,name,plan,credits,paused,created_at&order=created_at.desc&limit=500');
      const led = await db('ledger?select=user_id,t,type,cr,note,amt,tool,model&order=t.desc&limit=2000');
      return send(res, 200, { users, ledger: led });
    }
    const p = (await db(`profiles?email=eq.${encodeURIComponent(String(b.email || '').toLowerCase())}&select=id`))[0];
    if (!p) return send(res, 404, { error: 'No such customer.' });
    if (b.action === 'grant') { const n = Math.max(1, Math.min(100000, Math.round(Number(b.credits) || 0))); const bal = await rpc('grant_credits', { uid: p.id, amount: n, note: 'Gift from Framely', kind: 'bonus' }); return send(res, 200, { balance: bal }); }
    if (b.action === 'plan') { const plan = ['free', 'basic', 'pro', 'ultra'].includes(b.plan) ? b.plan : 'free'; await db(`profiles?id=eq.${p.id}`, { method: 'PATCH', body: JSON.stringify({ plan }) }); return send(res, 200, { ok: true }); }
    if (b.action === 'pause') { await db(`profiles?id=eq.${p.id}`, { method: 'PATCH', body: JSON.stringify({ paused: !!b.paused }) }); return send(res, 200, { ok: true }); }
    return send(res, 400, { error: 'Unknown action' });
  } catch (e) { return send(res, 500, { error: String(e.message || e).slice(0, 300) }); }
}
