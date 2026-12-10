create table if not exists public.player_game_activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  game_slug text not null check (char_length(game_slug) between 1 and 120 and game_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  play_count integer not null default 1 check (play_count > 0),
  first_played_at timestamptz not null default now(),
  last_played_at timestamptz not null default now(),
  primary key (user_id, game_slug)
);

create index if not exists player_game_activity_user_last_played_idx
  on public.player_game_activity (user_id, last_played_at desc);

insert into public.player_game_activity (user_id, game_slug, play_count, first_played_at, last_played_at)
select user_id, game_slug, 1, updated_at, updated_at
from public.player_game_sessions
on conflict (user_id, game_slug) do nothing;

insert into public.player_game_activity (user_id, game_slug, play_count, first_played_at, last_played_at)
select engagement.user_id, game.slug, 1, engagement.created_at, engagement.updated_at
from public.game_engagements as engagement
join public.published_games as game on game.id = engagement.game_id
on conflict (user_id, game_slug) do nothing;

alter table public.player_game_activity enable row level security;
revoke all on public.player_game_activity from public, anon, authenticated;
grant all on public.player_game_activity to service_role;

create or replace function public.record_player_game_play(p_user_id uuid, p_game_slug text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.player_game_activity (user_id, game_slug, play_count, first_played_at, last_played_at)
  values (p_user_id, p_game_slug, 1, now(), now())
  on conflict (user_id, game_slug) do update
    set play_count = least(public.player_game_activity.play_count::bigint + 1, 2147483647)::integer,
        last_played_at = excluded.last_played_at;
$$;

revoke all on function public.record_player_game_play(uuid, text) from public, anon, authenticated;
grant execute on function public.record_player_game_play(uuid, text) to service_role;

create table if not exists public.developer_profile_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.developer_profiles (user_id) on delete cascade,
  contact_email text not null
    check (
      char_length(btrim(contact_email)) between 3 and 254
      and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    ),
  email_confirmed_at timestamptz not null,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 100),
  social_url text not null check (char_length(social_url) between 1 and 2048 and social_url ~ '^https://'),
  website_url text check (website_url is null or (char_length(website_url) <= 2048 and website_url ~ '^https://')),
  bio text not null check (char_length(btrim(bio)) between 50 and 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_notes text check (reviewer_notes is null or char_length(reviewer_notes) <= 2000),
  reviewed_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint developer_profile_change_review_fields_check check (
    (status = 'pending' and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_at is not null)
  )
);

create index if not exists developer_profile_change_requests_user_submitted_idx
  on public.developer_profile_change_requests (user_id, submitted_at desc);
create index if not exists developer_profile_change_requests_status_submitted_idx
  on public.developer_profile_change_requests (status, submitted_at desc);
create unique index if not exists developer_profile_change_requests_one_pending_per_user_uidx
  on public.developer_profile_change_requests (user_id)
  where status = 'pending';

alter table public.developer_profile_change_requests enable row level security;
revoke all on public.developer_profile_change_requests from public, anon, authenticated;
grant all on public.developer_profile_change_requests to service_role;

create or replace function public.review_developer_profile_change(
  p_request_id uuid,
  p_decision text,
  p_reviewer_notes text,
  p_reviewer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.developer_profile_change_requests%rowtype;
  profile_row_count integer;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid developer profile change decision.';
  end if;

  update public.developer_profile_change_requests
  set status = p_decision,
      reviewer_notes = nullif(btrim(p_reviewer_notes), ''),
      reviewed_by = p_reviewer_id,
      reviewed_at = now(),
      updated_at = now()
  where id = p_request_id
    and status = 'pending'
  returning * into request_row;

  if not found then
    return null;
  end if;

  if p_decision = 'approved' then
    update public.developer_profiles
    set display_name = request_row.display_name,
        social_url = request_row.social_url,
        website_url = request_row.website_url,
        bio = request_row.bio,
        updated_at = now()
    where user_id = request_row.user_id
      and status = 'approved';

    get diagnostics profile_row_count = row_count;
    if profile_row_count = 0 then
      raise exception 'The approved developer profile is no longer available.';
    end if;
  end if;

  return to_jsonb(request_row);
end;
$$;

revoke all on function public.review_developer_profile_change(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.review_developer_profile_change(uuid, text, text, uuid) to service_role;
