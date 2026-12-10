create table if not exists public.developer_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint developer_profiles_review_state_check check (
    (status = 'pending' and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_at is not null)
  )
);

create unique index if not exists developer_profiles_contact_email_uidx
  on public.developer_profiles (lower(contact_email));
create index if not exists developer_profiles_status_submitted_idx
  on public.developer_profiles (status, submitted_at desc);

alter table public.developer_profiles enable row level security;
revoke all on public.developer_profiles from public, anon, authenticated;
grant all on public.developer_profiles to service_role;

-- Repair counters from the authoritative release history before the next release.
with latest_versions as (
  select game_id, max(version_number)::integer as version_number
  from public.published_game_versions
  group by game_id
)
update public.published_games as game
set current_version_number = greatest(game.current_version_number, latest.version_number),
    updated_at = clock_timestamp()
from latest_versions as latest
where latest.game_id = game.id
  and game.current_version_number < latest.version_number;

create or replace function public.publish_published_game_version(
  p_game_id uuid,
  p_submission_id uuid,
  p_launch_url text,
  p_agreement_reference text,
  p_agreement_signed_at date,
  p_hosting_verified_by text,
  p_hosting_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.published_games%rowtype;
  v_submission public.game_submissions%rowtype;
  v_latest_version integer;
  v_next_version integer;
begin
  select * into v_game
  from public.published_games
  where id = p_game_id
    and is_published = true
    and archived_at is null
    and license_status = 'signed'
  for update;

  if not found then
    return null;
  end if;

  select * into v_submission
  from public.game_submissions
  where id = p_submission_id
    and target_published_game_id = p_game_id
    and status = 'approved'
    and released_at is null
  for update;

  if not found or v_submission.developer_user_id is distinct from v_game.developer_user_id then
    return null;
  end if;

  select coalesce(max(version.version_number), 0)::integer
  into v_latest_version
  from public.published_game_versions as version
  where version.game_id = p_game_id;

  -- Use both the cached counter and immutable release history so an old/stale
  -- counter cannot make every subsequent release appear to be version 2.
  v_next_version := greatest(v_game.current_version_number, v_latest_version) + 1;

  insert into public.published_game_versions (
    game_id,
    submission_id,
    version_number,
    source_type,
    launch_url,
    agreement_reference,
    agreement_signed_at,
    hosting_verified_at,
    hosting_verified_by,
    hosting_notes
  ) values (
    v_game.id,
    v_submission.id,
    v_next_version,
    v_submission.source_type,
    p_launch_url,
    p_agreement_reference,
    p_agreement_signed_at,
    clock_timestamp(),
    p_hosting_verified_by,
    p_hosting_notes
  );

  update public.published_games
  set launch_url = p_launch_url,
      source_type = v_submission.source_type,
      current_version_number = v_next_version,
      updated_at = clock_timestamp()
  where id = v_game.id;

  update public.game_submissions
  set released_at = clock_timestamp()
  where id = v_submission.id;

  return pg_catalog.jsonb_build_object(
    'id', v_game.id,
    'slug', v_game.slug,
    'title', v_game.title,
    'versionNumber', v_next_version,
    'launchUrl', p_launch_url
  );
end;
$$;

revoke all on function public.publish_published_game_version(uuid, uuid, text, text, date, text, text) from public, anon, authenticated;
grant execute on function public.publish_published_game_version(uuid, uuid, text, text, date, text, text) to service_role;
