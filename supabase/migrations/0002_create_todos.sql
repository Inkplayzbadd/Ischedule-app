-- iSchedule to-do list schema
-- Run this in the Supabase SQL editor (or `supabase db push`) once per project.

create table if not exists public.todos (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) > 0),
  category    text not null default 'To-do LIST',
  color       text not null default 'blue',
  completed   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists todos_completed_created_idx
  on public.todos (completed, created_at);

alter table public.todos enable row level security;

-- The app talks to Supabase with the public anon key and has no login screen,
-- so these policies intentionally allow anonymous reads and writes. Tighten
-- them (or add auth.uid() checks) before putting real user data in here.
drop policy if exists "anyone can read todos" on public.todos;
create policy "anyone can read todos"
  on public.todos for select
  using (true);

drop policy if exists "anyone can create todos" on public.todos;
create policy "anyone can create todos"
  on public.todos for insert
  with check (true);

drop policy if exists "anyone can update todos" on public.todos;
create policy "anyone can update todos"
  on public.todos for update
  using (true);

drop policy if exists "anyone can delete todos" on public.todos;
create policy "anyone can delete todos"
  on public.todos for delete
  using (true);
