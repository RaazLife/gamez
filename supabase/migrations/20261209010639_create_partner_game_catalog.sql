create extension if not exists pgcrypto;

create table if not exists public.game_submissions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 80),
  developer_name text not null check (char_length(developer_name) between 1 and 100),
  developer_email text not null check (char_length(developer_email) between 3 and 254),
  developer_url text check (developer_url is null or developer_url ~ '^https://'),
  genre text not null check (char_length(genre) between 1 and 40),
  kicker text not null check (char_length(kicker) between 1 and 110),
  description text not null check (char_length(description) between 20 and 240),
  controls text not null default 'Use the controls shown in the game.' check (char_length(controls) <= 120),
  cover_url text check (cover_url is null or cover_url ~ '^https://'),
  source_type text not null check (source_type in ('hosted', 'uploaded')),
  source_url text check (source_url is null or source_url ~ '^https://'),
  build_object_path text unique,
  uploaded_file_name text,
  rights_confirmed boolean not null default false check (rights_confirmed),
  status text not null default 'pending' check (status in ('pending', 'reviewing', 'approved', 'rejected', 'takedown')),
  reviewer_notes text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint game_submissions_source_check check (
    (source_type = 'hosted' and source_url is not null and build_object_path is null)
    or
    (source_type = 'uploaded' and source_url is null and build_object_path is not null)
  )
);

create index if not exists game_submissions_status_created_idx
  on public.game_submissions (status, created_at desc);

create table if not exists public.game_submission_upload_tickets (
  id uuid primary key default gen_random_uuid(),
  object_path text not null unique,
  original_file_name text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create index if not exists game_submission_upload_tickets_expiry_idx
  on public.game_submission_upload_tickets (expires_at)
  where used_at is null;

create table if not exists public.published_games (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 1 and 80),
  genre text not null check (char_length(genre) between 1 and 40),
  kicker text not null check (char_length(kicker) between 1 and 110),
  description text not null check (char_length(description) between 1 and 240),
  long_description text not null check (char_length(long_description) between 1 and 1200),
  source_type text not null check (source_type in ('hosted', 'uploaded')),
  launch_url text not null check (launch_url ~ '^https://'),
  developer_name text not null check (char_length(developer_name) between 1 and 100),
  developer_url text check (developer_url is null or developer_url ~ '^https://'),
  cover_url text check (cover_url is null or cover_url ~ '^https://'),
  accent text not null default '#8fb887' check (accent ~ '^#[0-9a-fA-F]{6}$'),
  badge text not null default 'PARTNER GAME' check (char_length(badge) <= 32),
  play_time text not null default 'Quick play' check (char_length(play_time) <= 32),
  controls text not null default 'Use the controls shown in the game.' check (char_length(controls) <= 120),
  difficulty text not null default 'Varies by game' check (char_length(difficulty) <= 32),
  emoji text not null default '🎮' check (char_length(emoji) <= 8),
  license_status text not null default 'needs_agreement' check (license_status in ('needs_agreement', 'signed', 'revoked')),
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists published_games_live_idx
  on public.published_games (created_at desc)
  where is_published = true and license_status = 'signed';

alter table public.game_submissions enable row level security;
alter table public.game_submission_upload_tickets enable row level security;
alter table public.published_games enable row level security;

revoke all on public.game_submissions from anon, authenticated;
revoke all on public.game_submission_upload_tickets from anon, authenticated;
revoke all on public.published_games from anon, authenticated;
grant select on public.published_games to anon, authenticated;

drop policy if exists "Anyone can read licensed published games" on public.published_games;
create policy "Anyone can read licensed published games"
  on public.published_games
  for select
  to anon, authenticated
  using (is_published = true and license_status = 'signed');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'game-submissions',
  'game-submissions',
  false,
  52428800,
  array['application/zip', 'application/x-zip-compressed', 'application/octet-stream']
)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('game-builds', 'game-builds', true, 52428800, null)
on conflict (id) do nothing;

drop policy if exists "Public can read approved game build assets" on storage.objects;
create policy "Public can read approved game build assets"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'game-builds');
