import { env, send, RATE_AI, LONG_ON } from './_lib.js';
// Public settings for the browser. Never returns secret keys.
export default function handler(req, res) {
  send(res, 200, { hosted: true, supabaseUrl: env('SUPABASE_URL'), supabaseAnonKey: env('SUPABASE_ANON_KEY'), aiRate: RATE_AI, falReady: !!env('FAL_KEY'), longOn: LONG_ON });
}
