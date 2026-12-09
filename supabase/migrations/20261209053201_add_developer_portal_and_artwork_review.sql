alter table public.game_submissions
  add column if not exists developer_user_id uuid references auth.users (id) on delete set null;

alter table public.game_submission_upload_tickets
  add column if not exists developer_user_id uuid references auth.users (id) on delete set null;

alter table public.published_games
  add column if not exists developer_user_id uuid references auth.users (id) on delete set null,
  add column if not exists cover_object_path text,
  add column if not exists pending_cover_object_path text,
  add column if not exists pending_cover_requested_at timestamptz,
  add column if not exists developer_ads_interest boolean not null default false,
  add column if not exists developer_ads_interest_updated_at timestamptz;

create index if not exists game_submissions_developer_user_created_idx
  on public.game_submissions (developer_user_id, created_at desc)
  where developer_user_id is not null;

create index if not exists published_games_developer_user_idx
  on public.published_games (developer_user_id, created_at desc)
  where developer_user_id is not null;

create index if not exists published_games_pending_artwork_idx
  on public.published_games (pending_cover_requested_at desc)
  where pending_cover_object_path is not null;

create index if not exists published_games_developer_ads_interest_idx
  on public.published_games (developer_ads_interest_updated_at desc)
  where developer_ads_interest = true;

-- Thumbnail uploads stay private while waiting for a reviewer. Only approved art is copied
-- to the public bucket. Both buckets accept raster images only; SVG and arbitrary HTML are excluded.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'game-artwork-review',
  'game-artwork-review',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'game-artwork',
  'game-artwork',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can read approved developer game artwork" on storage.objects;
create policy "Public can read approved developer game artwork"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'game-artwork');
