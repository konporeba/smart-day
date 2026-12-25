create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Columns every synced table shares. Defaults everywhere let the client upsert partial rows.
create table private.sync_base (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.folders (like private.sync_base including all,
  name text not null default '', sort_order double precision not null default 0,
  collapsed boolean not null default false);

create table public.lists (like private.sync_base including all,
  folder_id uuid, name text not null default '', icon text, color text,
  kind text not null default 'task' check (kind in ('task','note')),
  view_mode text not null default 'list' check (view_mode in ('list','board','timeline')),
  group_by text, sort_by text, pinned boolean not null default false,
  hidden_from_smart boolean not null default false,
  archived_at timestamptz, sort_order double precision not null default 0);

create table public.sections (like private.sync_base including all,
  list_id uuid, name text not null default '', sort_order double precision not null default 0);

create table public.tags (like private.sync_base including all,
  parent_id uuid, name text not null default '', color text, pinned boolean not null default false,
  view_mode text not null default 'list', group_by text, sort_by text,
  sort_order double precision not null default 0);

create table public.filters (like private.sync_base including all,
  name text not null default '', icon text, color text, rule jsonb not null default '{}',
  view_mode text not null default 'list', group_by text, sort_by text,
  pinned boolean not null default false, sort_order double precision not null default 0);

-- list_id null means Inbox. status: 0 open, 2 done, -1 won't do. priority: 0, 1, 3, 5.
create table public.tasks (like private.sync_base including all,
  list_id uuid, section_id uuid, parent_id uuid,
  kind text not null default 'text' check (kind in ('text','checklist','note')),
  title text not null default '', content text not null default '',
  items jsonb not null default '[]',
  start_at timestamptz, due_at timestamptz, all_day boolean not null default true,
  time_zone text, floating boolean not null default false,
  priority smallint not null default 0 check (priority in (0,1,3,5)),
  progress smallint not null default 0 check (progress between 0 and 100),
  status smallint not null default 0 check (status in (0,2,-1)),
  completed_at timestamptz, reminders text[] not null default '{}',
  repeat_rule text, repeat_from text not null default 'due' check (repeat_from in ('due','completion')),
  tag_ids uuid[] not null default '{}', pinned boolean not null default false,
  estimate_minutes integer, estimate_pomos integer,
  sort_order double precision not null default 0);

create table public.comments (like private.sync_base including all,
  task_id uuid, body text not null default '');

create table public.task_events (like private.sync_base including all,
  task_id uuid, action text not null default '', detail jsonb not null default '{}');

create table public.attachments (like private.sync_base including all,
  task_id uuid, path text not null default '', name text not null default '',
  mime text not null default '', size_bytes bigint not null default 0);

create table public.templates (like private.sync_base including all,
  kind text not null default 'text', title text not null default '', content text not null default '',
  items jsonb not null default '[]', tag_ids uuid[] not null default '{}',
  sort_order double precision not null default 0);

create table public.habit_sections (like private.sync_base including all,
  name text not null default '', sort_order double precision not null default 0);

create table public.habits (like private.sync_base including all,
  section_id uuid, name text not null default '', icon text, color text,
  quote text not null default '', kind text not null default 'yesno' check (kind in ('yesno','amount')),
  goal numeric not null default 1, step numeric not null default 1, unit text not null default 'times',
  repeat_rule text not null default 'FREQ=DAILY;INTERVAL=1', reminders text[] not null default '{}',
  target_days integer not null default 0, start_date date, auto_log boolean not null default false,
  archived_at timestamptz, sort_order double precision not null default 0);

create table public.habit_checkins (like private.sync_base including all,
  habit_id uuid, day date, value numeric not null default 0, goal numeric not null default 1,
  status smallint not null default 0, checked_at timestamptz, note text not null default '', mood smallint);

create table public.focus_sessions (like private.sync_base including all,
  kind text not null default 'pomo' check (kind in ('pomo','stopwatch')),
  start_at timestamptz, end_at timestamptz, pause_seconds integer not null default 0,
  task_id uuid, habit_id uuid, title text not null default '', note text not null default '',
  manual boolean not null default false);

create table public.countdowns (like private.sync_base including all,
  name text not null default '', kind text not null default 'countdown'
    check (kind in ('countdown','holiday','birthday','anniversary')),
  day date, ignore_year boolean not null default false, show_age boolean not null default false,
  repeat_rule text, reminders text[] not null default '{}', note text not null default '',
  icon text, color text, pinned boolean not null default false,
  archived_at timestamptz, sort_order double precision not null default 0);

-- One row per user; id equals the user's id.
create table public.preferences (like private.sync_base including all,
  data jsonb not null default '{}');

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['folders','lists','sections','tags','filters','tasks','comments','task_events',
    'attachments','templates','habit_sections','habits','habit_checkins','focus_sessions','countdowns','preferences']
  loop
    execute format('alter table public.%I add constraint %I foreign key (user_id) references auth.users(id) on delete cascade', t, t || '_user_fk');
    execute format('create index %I on public.%I (user_id, updated_at, id)', t || '_sync_idx', t);
    execute format('create trigger touch before insert or update on public.%I for each row execute function private.touch_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy owner_only on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

-- Sign-ups are refused unless the address was approved first.
create table private.allowed_emails (email text primary key check (email = lower(email)));
create function private.check_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.allowed_emails a where a.email = lower(new.email)) then
    raise exception 'Sign-ups are closed for this app';
  end if;
  return new;
end $$;
revoke all on function private.check_signup() from public, anon, authenticated;
create trigger check_signup before insert on auth.users for each row execute function private.check_signup();

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 20971520);
create policy attachments_owner on storage.objects for all to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
