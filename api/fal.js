import { send, readJson, getUser, rpc, db, falAuth, FAL_EP, RATE_AI, LONG_EP, LONG_ON, RATE_LONG, isAdmin } from './_lib.js';
const MERGE_EP = 'fal-ai/ffmpeg-api/merge-audio-video';
// One endpoint, three steps: upload (signed URL), submit (charges credits), status (refunds on failure).
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  const user = await getUser(req);
  if (!user) return send(res, 401, { error: 'Please sign in again.' });
  const b = await readJson(req);
  try {
    const prof = (await db(`profiles?id=eq.${user.id}&select=paused`))[0];
    if (!prof || prof.paused) return send(res, 403, { error: 'This account is paused. Please contact Framely support.' });
    if (b.action === 'upload') {
      const name = String(b.name || 'video.mp4').replace(/[^\w.\-]/g, '_').slice(0, 80), type = /^video\//.test(b.type) ? b.type : 'video/mp4';
      const r = await fetch('https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3', { method: 'POST', headers: falAuth(), body: JSON.stringify({ file_name: name, content_type: type }) });
      if (!r.ok) return send(res, 502, { error: 'fal upload could not start: ' + (await r.text()).slice(0, 200) });
      const j = await r.json(); return send(res, 200, { upload_url: j.upload_url, file_url: j.file_url });
    }
    if (b.action === 'submit') {
      const full = Math.max(0.5, Number(b.full) || 0);
      const start = Math.max(0, Math.min(full, Number(b.start) || 0));
      const MAX = LONG_ON ? 60 : 20;
      const end = Math.min(full, start + MAX, Number(b.end) || full);
      const seconds = Math.max(0.5, end - start);
      let url = String(b.video_url || '');
      if (!/^https:\/\/[\w.-]*fal\.media\//.test(url)) return send(res, 400, { error: 'Upload the video first.' });
      const LONG = seconds > 20.05, EP = LONG ? LONG_EP : FAL_EP;
      const owner = isAdmin(user); // the owner pays fal directly: no app credits
      const credits = owner ? 0 : Math.ceil(seconds * (LONG ? RATE_LONG : RATE_AI));
      const usd = +(seconds * (LONG ? 0.10 : 0.053)).toFixed(3);
      const res2 = ['480p', '720p', '1080p'].includes(b.resolution) ? b.resolution : '720p';
      const prompt = String(b.prompt || '').slice(0, 600) || 'The same scene, extended naturally to the left and right, same place, same light, same camera, realistic.';
      const frames = Math.min(481, Math.max(9, Math.round(seconds * 24 / 8) * 8 + 1));
      let bal;
      if (credits) try { bal = await rpc('spend_credits', { uid: user.id, amount: credits, note: `Smart Reframe · AI scene · ${seconds.toFixed(1)} s · ${res2}`, tool: 'Smart Reframe', model: 'ltx' }); }
      catch (e) { return send(res, 402, { error: e.message === 'not_enough_credits' ? `Not enough credits: this needs ${credits}.` : e.message }); }
      if (start > 0.05 || end < full - 0.05) { // cut the chosen 20 s (keeps picture and sound)
        const t = await fetch('https://fal.run/fal-ai/workflow-utilities/trim-video', { method: 'POST', headers: falAuth(), body: JSON.stringify({ video_url: url, start_time: +start.toFixed(3), end_time: +end.toFixed(3) }) });
        const tj = t.ok ? await t.json().catch(() => ({})) : {};
        if (!tj.video || !tj.video.url) { if (credits) await rpc('spend_credits', { uid: user.id, amount: -credits, note: 'Refund · could not cut the video', tool: 'Smart Reframe', model: 'ltx' }); return send(res, 502, { error: 'Could not cut your 20 seconds. Credits refunded. Try again.' }); }
        url = tj.video.url;
      }
      const input = LONG ? { video_url: url, aspect_ratio: '16:9', resolution: res2 === '1080p' ? '1080p' : '720p' } : { prompt, video_url: url, aspect_ratio: '16:9', output_resolution: res2, num_frames: frames, frames_per_second: 24, source_scale: 1, video_strength: 1, generate_audio: false };
      const q = await fetch('https://queue.fal.run/' + EP, { method: 'POST', headers: falAuth(), body: JSON.stringify(input) });
      if (!q.ok) { if (credits) await rpc('spend_credits', { uid: user.id, amount: -credits, note: 'Refund · fal did not accept the job', tool: 'Smart Reframe', model: 'ltx' }); return send(res, 502, { error: 'fal did not accept the job: ' + (await q.text()).slice(0, 200) }); }
      const j = await q.json();
      await db('jobs', { method: 'POST', body: JSON.stringify({ user_id: user.id, request_id: j.request_id, endpoint: EP, credits, seconds, status: 'queued', source_url: b.sound === false ? null : url }) });
      return send(res, 200, { request_id: j.request_id, credits, balance: bal, usd, owner });
    }
    if (b.action === 'status') {
      const rows = await db(`jobs?request_id=eq.${encodeURIComponent(b.request_id || '')}&user_id=eq.${user.id}&select=*`);
      const job = rows && rows[0]; if (!job) return send(res, 404, { error: 'Job not found.' });
      if (job.status === 'done') return send(res, 200, { status: 'done', video_url: job.video_url });
      const base = 'https://queue.fal.run/' + (job.endpoint || FAL_EP).split('/').slice(0, 2).join('/') + '/requests/' + job.request_id;
      const s = await fetch(base + '/status', { headers: falAuth() }); const sj = s.ok ? await s.json() : { status: 'UNKNOWN' };
      if (job.merge_id) { // step 2: put the original sound back
        const mb = 'https://queue.fal.run/fal-ai/ffmpeg-api/requests/' + job.merge_id;
        const ms = await fetch(mb + '/status', { headers: falAuth() }); const msj = ms.ok ? await ms.json() : { status: 'UNKNOWN' };
        if (msj.status !== 'COMPLETED') return send(res, 200, { status: 'running', step: 'sound' });
        const mr = await fetch(mb, { headers: falAuth() }); const mrj = await mr.json().catch(() => ({}));
        const v = (mrj && mrj.video && mrj.video.url) || job.silent_url;
        await db(`jobs?id=eq.${job.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'done', video_url: v }) });
        return send(res, 200, { status: 'done', video_url: v, sound: v !== job.silent_url });
      }
      if (sj.status === 'COMPLETED') {
        const r = await fetch(base, { headers: falAuth() }); const rj = await r.json().catch(() => ({}));
        const v = rj && rj.video && rj.video.url;
        if (v && !job.source_url) { await db(`jobs?id=eq.${job.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'done', video_url: v }) }); return send(res, 200, { status: 'done', video_url: v, sound: null }); }
        if (v) {
          const m = await fetch('https://queue.fal.run/' + MERGE_EP, { method: 'POST', headers: falAuth(), body: JSON.stringify({ video_url: v, audio_url: job.source_url }) });
          const mj = m.ok ? await m.json().catch(() => ({})) : {};
          if (mj.request_id) { await db(`jobs?id=eq.${job.id}`, { method: 'PATCH', body: JSON.stringify({ merge_id: mj.request_id, silent_url: v }) }); return send(res, 200, { status: 'running', step: 'sound' }); }
          await db(`jobs?id=eq.${job.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'done', video_url: v }) }); return send(res, 200, { status: 'done', video_url: v, sound: false });
        }
        if (!job.refunded && job.credits > 0) { await rpc('spend_credits', { uid: user.id, amount: -job.credits, note: 'Refund · AI job failed', tool: 'Smart Reframe', model: 'ltx' }); await db(`jobs?id=eq.${job.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'failed', refunded: true }) }); }
        return send(res, 200, { status: 'failed', error: 'fal could not make this video. Your credits were refunded.' });
      }
      return send(res, 200, { status: sj.status === 'IN_PROGRESS' ? 'running' : 'queued', position: sj.queue_position ?? null });
    }
    return send(res, 400, { error: 'Unknown action' });
  } catch (e) { return send(res, 500, { error: String(e.message || e).slice(0, 300) }); }
}
