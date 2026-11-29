create table if not exists public.reach_profiles (
  user_id text primary key,
  name text,
  avatar_url text,
  marketing_push_opt_out boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.reach_profiles enable row level security;
alter table public.device_push_tokens add column if not exists app text;
