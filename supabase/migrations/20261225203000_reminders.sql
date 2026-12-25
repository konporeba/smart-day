-- Reminders that arrive when SmartDay is closed.
-- pg_cron calls the `remind` edge function once a minute; it works out what is due and sends web pushes.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%' and length(endpoint) < 2000),
  p256dh text not null, auth text not null,
  name text not null default '',
  created_at timestamptz not null default now()
);
create index push_devices_user on public.push_devices (user_id);
alter table public.push_devices enable row level security;
create policy owner_only on public.push_devices for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.push_devices from anon;

-- One row. The function creates its own signing keys here on first use, so no key is ever written by hand.
create table private.push_state (
  one boolean primary key default true check (one),
  tick_secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  public_key text, private_key text,
  last_run timestamptz not null default now()
);
insert into private.push_state default values;
revoke all on private.push_state from public, anon, authenticated;

-- Tasks that can ring at all: a small slice of the history.
create index tasks_ringing on public.tasks (user_id) where status = 0 and deleted_at is null and start_at is not null;

select cron.schedule('smartday-remind', '* * * * *', $$
  select net.http_post(
    url := 'https://kkuttvsacfdmxafknbht.supabase.co/functions/v1/remind',
    headers := jsonb_build_object('content-type', 'application/json', 'x-tick', (select tick_secret from private.push_state)),
    body := '{}'::jsonb, timeout_milliseconds := 20000)
  where exists (select 1 from public.push_devices)
$$);
-- The job log would otherwise grow by 1,440 rows a day.
select cron.schedule('smartday-tidy', '17 3 * * *', $$ delete from cron.job_run_details where end_time < now() - interval '3 days' $$);
