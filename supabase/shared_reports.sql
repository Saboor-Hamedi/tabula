-- Run once in Supabase SQL Editor to enable cross-device short share links (/share/:id)
create table if not exists public.shared_reports (
  id text primary key,
  title text not null,
  dataset_name text,
  content text not null,
  images jsonb not null default '[]'::jsonb,
  password_hash text,
  created_at timestamptz not null default now()
);

alter table public.shared_reports enable row level security;

drop policy if exists "Anyone can read shared reports" on public.shared_reports;
create policy "Anyone can read shared reports"
  on public.shared_reports
  for select
  using (true);

drop policy if exists "Anyone can create shared reports" on public.shared_reports;
create policy "Anyone can create shared reports"
  on public.shared_reports
  for insert
  with check (char_length(id) between 4 and 32 and char_length(content) <= 120000);
