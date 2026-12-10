alter table public.published_games
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by_user_id uuid references auth.users (id) on delete set null,
  add column if not exists current_version_number integer not null default 1 check (current_version_number >= 1);

alter table public.game_submissions
  add column if not exists target_published_game_id uuid references public.published_games (id) on delete set null,
  add column if not exists released_at timestamptz;

create index if not exists game_submissions_target_game_created_idx
  on public.game_submissions (target_published_game_id, created_at desc)
  where target_published_game_id is not null;

create unique index if not exists game_submissions_one_open_version_per_game_uidx
  on public.game_submissions (target_published_game_id)
  where target_published_game_id is not null
    and released_at is null
    and status in ('pending', 'reviewing', 'approved');

create table if not exists public.published_game_versions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.published_games (id) on delete cascade,
  submission_id uuid not null unique references public.game_submissions (id) on delete restrict,
  version_number integer not null check (version_number >= 1),
  source_type text not null check (source_type in ('hosted', 'uploaded')),
  launch_url text not null check (launch_url ~ '^https://'),
  agreement_reference text not null check (char_length(btrim(agreement_reference)) between 3 and 120),
  agreement_signed_at date not null,
  hosting_verified_at timestamptz not null,
  hosting_verified_by text not null check (char_length(btrim(hosting_verified_by)) between 3 and 254),
  hosting_notes text not null check (char_length(btrim(hosting_notes)) between 20 and 1000),
  created_at timestamptz not null default now(),
  unique (game_id, version_number)
);

alter table public.published_game_versions enable row level security;
revoke all on public.published_game_versions from public, anon, authenticated;
grant select on public.published_game_versions to service_role;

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
)
select
  game.id,
  game.source_submission_id,
  greatest(game.current_version_number, 1),
  game.source_type,
  game.launch_url,
  game.agreement_reference,
  game.agreement_signed_at,
  game.hosting_verified_at,
  game.hosting_verified_by,
  game.hosting_notes
from public.published_games as game
where game.source_submission_id is not null
  and game.license_status = 'signed'
  and game.agreement_reference is not null
  and game.agreement_signed_at is not null
  and game.hosting_verified_at is not null
  and game.hosting_verified_by is not null
  and game.hosting_notes is not null
on conflict do nothing;

-- Reversible archive only unpublishes a project. Keep its slug and player_game_sessions
-- rows intact so an admin restore makes existing checkpoints available again.
create or replace function public.archive_published_game(
  p_game_id uuid,
  p_developer_user_id uuid,
  p_archived_by_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slug text;
begin
  update public.published_games as game
  set is_published = false,
      archived_at = clock_timestamp(),
      archived_by_user_id = p_archived_by_user_id,
      updated_at = clock_timestamp()
  where game.id = p_game_id
    and game.is_published = true
    and game.license_status = 'signed'
    and game.source_submission_id is not null
    and (p_developer_user_id is null or game.developer_user_id = p_developer_user_id)
  returning game.slug into v_slug;

  if not found then
    return null;
  end if;

  return pg_catalog.jsonb_build_object('slug', v_slug);
end;
$$;

create or replace function public.restore_published_game(p_game_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slug text;
  v_title text;
  v_version integer;
begin
  update public.published_games as game
  set is_published = true,
      archived_at = null,
      archived_by_user_id = null,
      updated_at = clock_timestamp()
  where game.id = p_game_id
    and game.is_published = false
    and game.archived_at is not null
    and game.license_status = 'signed'
    and game.source_submission_id is not null
    and exists (
      select 1
      from public.game_submissions as submission
      where submission.id = game.source_submission_id
        and submission.status = 'approved'
    )
  returning game.slug, game.title, game.current_version_number
    into v_slug, v_title, v_version;

  if not found then
    return null;
  end if;

  return pg_catalog.jsonb_build_object(
    'slug', v_slug,
    'title', v_title,
    'versionNumber', v_version
  );
end;
$$;

create or replace function public.create_published_game_with_version(p_game jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_submission_id uuid;
  v_submission public.game_submissions%rowtype;
  v_game public.published_games%rowtype;
begin
  v_submission_id := nullif(p_game ->> 'source_submission_id', '')::uuid;
  select * into v_submission
  from public.game_submissions
  where id = v_submission_id
  for update;

  if not found or v_submission.status <> 'approved' then
    raise exception 'Only an approved submission can be published.' using errcode = '23514';
  end if;
  if v_submission.developer_user_id is distinct from nullif(p_game ->> 'developer_user_id', '')::uuid
     or v_submission.title is distinct from p_game ->> 'title'
     or v_submission.source_type is distinct from p_game ->> 'source_type' then
    raise exception 'The publication record does not match its verified submission.' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.published_games where source_submission_id = v_submission_id
  ) then
    raise exception 'This submission already has a publication record.' using errcode = '23505';
  end if;

  insert into public.published_games (
    source_submission_id,
    developer_user_id,
    slug,
    title,
    genre,
    kicker,
    description,
    long_description,
    source_type,
    launch_url,
    developer_name,
    developer_url,
    cover_url,
    controls,
    license_status,
    agreement_reference,
    agreement_signed_at,
    hosting_verified_at,
    hosting_verified_by,
    hosting_notes,
    current_version_number,
    is_published,
    updated_at
  ) values (
    v_submission.id,
    v_submission.developer_user_id,
    p_game ->> 'slug',
    v_submission.title,
    v_submission.genre,
    v_submission.kicker,
    v_submission.description,
    v_submission.description,
    v_submission.source_type,
    p_game ->> 'launch_url',
    v_submission.developer_name,
    v_submission.developer_url,
    v_submission.cover_url,
    v_submission.controls,
    'signed',
    p_game ->> 'agreement_reference',
    (p_game ->> 'agreement_signed_at')::date,
    (p_game ->> 'hosting_verified_at')::timestamptz,
    p_game ->> 'hosting_verified_by',
    p_game ->> 'hosting_notes',
    1,
    true,
    clock_timestamp()
  ) returning * into v_game;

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
    1,
    v_game.source_type,
    v_game.launch_url,
    v_game.agreement_reference,
    v_game.agreement_signed_at,
    v_game.hosting_verified_at,
    v_game.hosting_verified_by,
    v_game.hosting_notes
  );

  return pg_catalog.jsonb_build_object(
    'id', v_game.id,
    'slug', v_game.slug,
    'title', v_game.title,
    'is_published', v_game.is_published,
    'license_status', v_game.license_status,
    'agreement_signed_at', v_game.agreement_signed_at,
    'hosting_verified_at', v_game.hosting_verified_at,
    'current_version_number', v_game.current_version_number
  );
end;
$$;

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

  v_next_version := v_game.current_version_number + 1;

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

revoke all on function public.archive_published_game(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.restore_published_game(uuid) from public, anon, authenticated;
revoke all on function public.create_published_game_with_version(jsonb) from public, anon, authenticated;
revoke all on function public.publish_published_game_version(uuid, uuid, text, text, date, text, text) from public, anon, authenticated;
grant execute on function public.archive_published_game(uuid, uuid, uuid) to service_role;
grant execute on function public.restore_published_game(uuid) to service_role;
grant execute on function public.create_published_game_with_version(jsonb) to service_role;
grant execute on function public.publish_published_game_version(uuid, uuid, text, text, date, text, text) to service_role;
