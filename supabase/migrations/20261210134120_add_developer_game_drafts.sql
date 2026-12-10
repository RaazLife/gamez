create extension if not exists pgcrypto;

create table if not exists public.developer_game_drafts (
  id uuid primary key default gen_random_uuid(),
  developer_user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('submission', 'version_update')),
  target_published_game_id uuid references public.published_games (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 80),
  genre text not null default '' check (char_length(genre) <= 40),
  kicker text not null default '' check (char_length(kicker) <= 110),
  description text not null default '' check (char_length(description) <= 240),
  controls text not null default '' check (char_length(controls) <= 120),
  cover_url text check (cover_url is null or cover_url ~ '^https://'),
  source_type text not null default 'uploaded' check (source_type in ('hosted', 'uploaded')),
  build_method text not null default 'zip_upload' check (build_method in ('hosted_url', 'code_editor', 'zip_upload')),
  source_url text check (source_url is null or source_url ~ '^https://'),
  build_object_path text check (build_object_path is null or build_object_path ~ '^incoming/[0-9a-f-]{36}\.zip$'),
  uploaded_file_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint developer_game_drafts_target_check check (
    (kind = 'submission' and target_published_game_id is null)
    or (kind = 'version_update' and target_published_game_id is not null)
  ),
  constraint developer_game_drafts_source_check check (
    (source_type = 'hosted' and build_method = 'hosted_url')
    or (source_type = 'uploaded' and build_method in ('code_editor', 'zip_upload'))
  )
);

create index if not exists developer_game_drafts_owner_kind_updated_idx
  on public.developer_game_drafts (developer_user_id, kind, updated_at desc);
create unique index if not exists developer_game_drafts_one_version_per_game_uidx
  on public.developer_game_drafts (developer_user_id, target_published_game_id)
  where kind = 'version_update';
create index if not exists game_submission_upload_tickets_developer_expiry_idx
  on public.game_submission_upload_tickets (developer_user_id, expires_at desc)
  where developer_user_id is not null and used_at is null;

alter table public.developer_game_drafts enable row level security;
revoke all on public.developer_game_drafts from public, anon, authenticated;
grant all on public.developer_game_drafts to service_role;
