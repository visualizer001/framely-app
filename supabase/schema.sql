-- Framely database. Run once in Supabase (SQL editor or via the connector).
create table if not exists public.profiles(
  id uuid primary key references auth.users on delete cascade,
  email text, name text, plan text not null default 'free',
  credits integer not null default 0, paused boolean not null default false,
  created_at timestamptz not null default now());
create table if not exists public.ledger(
  id bigserial primary key, user_id uuid not null references auth.users on delete cascade,
  t timestamptz not null default now(), type text not null, cr integer not null,
  note text, bal integer not null, amt numeric, tool text, model text);
create table if not exists public.jobs(
  id bigserial primary key, user_id uuid not null references auth.users on delete cascade,
  request_id text unique, endpoint text, credits integer not null, seconds numeric,
  status text not null default 'queued', video_url text, refunded boolean not null default false,
  created_at timestamptz not null default now());
create index if not exists ledger_user_idx on public.ledger(user_id, t desc);
create index if not exists jobs_user_idx on public.jobs(user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.ledger enable row level security;
alter table public.jobs enable row level security;
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select using ((select auth.uid()) = id);
drop policy if exists "read own ledger" on public.ledger;
create policy "read own ledger" on public.ledger for select using ((select auth.uid()) = user_id);
drop policy if exists "read own jobs" on public.jobs;
create policy "read own jobs" on public.jobs for select using ((select auth.uid()) = user_id);
-- No insert/update/delete policies: only the server (service role) changes credits.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare free int := 30;
begin
  insert into public.profiles(id, email, name, credits)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), free);
  insert into public.ledger(user_id, type, cr, note, bal) values (new.id, 'bonus', free, 'Welcome bonus · '||free||' free credits', free);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Spend (amount > 0) or refund (amount < 0). Fails if not enough credits.
create or replace function public.spend_credits(uid uuid, amount int, note text, tool text default null, model text default null)
returns int language plpgsql security definer set search_path = public as $$
declare b int;
begin
  update public.profiles set credits = credits - amount where id = uid and credits >= amount and not paused returning credits into b;
  if b is null then raise exception 'not_enough_credits'; end if;
  insert into public.ledger(user_id, type, cr, note, bal, tool, model)
  values (uid, case when amount < 0 then 'refund' else 'use' end, -amount, note, b, tool, model);
  return b;
end $$;
-- Owner gift / plan credits (amount > 0).
create or replace function public.grant_credits(uid uuid, amount int, note text, kind text default 'bonus', paid numeric default null)
returns int language plpgsql security definer set search_path = public as $$
declare b int;
begin
  update public.profiles set credits = credits + amount where id = uid returning credits into b;
  insert into public.ledger(user_id, type, cr, note, bal, amt) values (uid, kind, amount, note, b, paid);
  return b;
end $$;
revoke execute on function public.spend_credits(uuid,int,text,text,text) from public, anon, authenticated;
revoke execute on function public.grant_credits(uuid,int,text,text,numeric) from public, anon, authenticated;
grant execute on function public.spend_credits(uuid,int,text,text,text) to service_role;
grant execute on function public.grant_credits(uuid,int,text,text,numeric) to service_role;

-- Original-sound step (safe to run again)
alter table public.jobs add column if not exists source_url text;
alter table public.jobs add column if not exists merge_id text;
alter table public.jobs add column if not exists silent_url text;
