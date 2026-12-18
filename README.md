# Framely

Prompt-first AI video editor for Indian creators. Static front end (`index.html`) + Vercel serverless functions (`api/`) + Supabase (login and credits).

## What runs where
- **Browser**: the editor. Crop, silence cut, captions and export run on the customer's own device.
- **`api/fal.js`**: uploads the video to fal, takes credits, runs LTX 2.3 Quality Outpaint (vertical to horizontal AI scene), refunds if the job fails.
- **`api/credits.js`**: takes credits for the quick tools.
- **`api/admin.js`**: owner-only (the `ADMIN_EMAIL` account): list customers, gift credits, change plan, pause, read the real fal balance.
- **Owner mode:** signed in as `ADMIN_EMAIL`, the app shows your real fal balance and the $ cost of each video, and never charges you app credits. Customers see only their plan credits.
- **Supabase**: accounts (email + Google), `profiles`, `ledger`, `jobs`. New accounts get 30 free credits.

## Setup (one time)
1. **Supabase**: create a project, open SQL Editor, run `supabase/schema.sql`.
   - Authentication → URL Configuration → Site URL = your Vercel URL (e.g. `https://framely.vercel.app`), and add it to Redirect URLs.
   - Authentication → Providers → Google: turn on, paste your Google OAuth client ID and secret.
2. **Vercel**: Add New → Project → import this GitHub repo → Framework preset "Other" → Deploy.
3. **Vercel → Settings → Environment Variables** (never put these in code or chat):
   | Name | Where to find it |
   |---|---|
   | `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
   | `SUPABASE_ANON_KEY` | same page, `anon` `public` key |
   | `SUPABASE_SERVICE_ROLE_KEY` | same page, `service_role` key (secret) |
   | `FAL_KEY` | fal.ai → Dashboard → Keys |
   | `ADMIN_EMAIL` | the email you sign in with as the owner |
   | `FAL_ADMIN_KEY` (optional) | a fal key with **billing read** access (fal → Keys → preset "Billing" or "Read-only"), so the app can show your real fal balance. If missing, `FAL_KEY` is tried. |
   | `AI_CREDITS_PER_SEC` | optional, default 15 (AI scene, up to 20 s) |
   | `LONG_VIDEOS` | optional: set to `1` to allow 21–60 s clips (they go to LTX 2.3 Reframe automatically) |
   | `AI_LONG_CREDITS_PER_SEC` | optional, default 30 (long clips; fal costs $0.10/s) |
   Then Deployments → Redeploy.

## Owner console
Open `https://<your-site>/#fhq-2611` while signed in to the app with `ADMIN_EMAIL`. Do not share this link.

## Not live yet
- Payments (Razorpay / UPI). Plan buttons show "coming soon"; gift credits from the owner console.
- AI Director's Claude brief runs only inside the claude.ai prototype; here it uses the built-in rules.
