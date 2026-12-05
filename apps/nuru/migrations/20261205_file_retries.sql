-- One row per "Try again" that started a generation, so retries can be capped per person per day like
-- uploads and asks (each run can send ~150k tokens to the model; 2026-12-04 review).
create table file_retries (
  id bigserial primary key,
  owner_id text not null,
  file_id uuid not null references files(id) on delete cascade,
  created_at timestamptz not null default now());
create index file_retries_owner_recent on file_retries (owner_id, created_at);
