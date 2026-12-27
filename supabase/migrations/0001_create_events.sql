-- iSchedule schema
-- Run this in the Supabase SQL editor (or `supabase db push`) once per project.

create table if not exists public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) > 0),
  date        date not null,
  start_time  time not null,
  end_time    time not null,
  color       text not null default 'violet',
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  check (end_time > start_time)
);

create index if not exists events_date_start_idx
  on public.events (date, start_time);

alter table public.events enable row level security;

-- The app talks to Supabase with the public anon key and has no login screen,
-- so these policies intentionally allow anonymous reads and writes. Tighten
-- them (or add auth.uid() checks) before putting real user data in here.
drop policy if exists "anyone can read events" on public.events;
create policy "anyone can read events"
  on public.events for select
  using (true);

drop policy if exists "anyone can create events" on public.events;
create policy "anyone can create events"
  on public.events for insert
  with check (true);

drop policy if exists "anyone can update events" on public.events;
create policy "anyone can update events"
  on public.events for update
  using (true);

drop policy if exists "anyone can delete events" on public.events;
create policy "anyone can delete events"
  on public.events for delete
  using (true);
