import { send, readJson, getUser, rpc, db, isAdmin } from './_lib.js';
// Takes credits for quick (non-AI) tools, so the balance is the same on every device.
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  const user = await getUser(req);
  if (!user) return send(res, 401, { error: 'Please sign in again.' });
  const b = await readJson(req);
  if (b.action !== 'spend') return send(res, 400, { error: 'Unknown action' });
  if (isAdmin(user)) return send(res, 200, { balance: null, owner: true }); // the owner is never charged app credits
  try {
    const p = (await db(`profiles?id=eq.${user.id}&select=paused`))[0];
    if (!p || p.paused) return send(res, 403, { error: 'This account is paused.' });
    const amount = Math.max(1, Math.min(200, Math.round(Number(b.amount) || 0)));
    const bal = await rpc('spend_credits', { uid: user.id, amount, note: String(b.note || 'Export').slice(0, 160), tool: String(b.tool || '').slice(0, 40) || null, model: null });
    return send(res, 200, { balance: bal });
  } catch (e) { return send(res, e.message === 'not_enough_credits' ? 402 : 500, { error: e.message === 'not_enough_credits' ? 'Not enough credits.' : String(e.message).slice(0, 200) }); }
}
