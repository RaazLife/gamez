alter table public.published_games
  drop constraint if exists published_games_house_promotion_eligibility_review_check;

alter table public.published_games
  alter column house_promotion_eligible set default true;

-- The existing column is retained for compatibility with older clients, but it
-- now mirrors the signed-license prerequisite rather than a per-title opt-in.
update public.published_games
set house_promotion_eligible = (license_status = 'signed')
where house_promotion_eligible is distinct from (license_status = 'signed');

comment on column public.published_games.house_promotion_eligible is
  'Legacy compatibility marker mirrored from license_status = signed; first-party house-promotion display is determined by public listing status and does not use per-title opt-in.';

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
    current_release_ads_policy_confirmed,
    is_published,
    house_promotion_eligible,
    house_promotion_eligibility_reviewed_at,
    house_promotion_eligibility_reviewed_by,
    house_promotion_eligibility_review_notes,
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
    v_submission.ads_policy_confirmed,
    true,
    true,
    null,
    null,
    null,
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
    'current_version_number', v_game.current_version_number,
    'house_promotion_eligible', true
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
      current_release_ads_policy_confirmed = v_submission.ads_policy_confirmed,
      house_promotion_eligible = true,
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
    'launchUrl', p_launch_url,
    'housePromotionEligible', true
  );
end;
$$;

create or replace function public.record_house_promotion_event(
  p_event_id uuid,
  p_game_id uuid,
  p_placement text,
  p_event_type text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_rows bigint;
begin
  if p_event_id is null or p_game_id is null or p_placement is null or p_event_type is null
    or p_placement not in (
      'after-frame',
      'sidebar',
      'in-frame-level-end',
      'in-frame-pause',
      'in-frame-user-requested',
      'in-frame-player'
    )
    or p_event_type not in ('impression', 'click') then
    raise exception 'Invalid house-promotion event' using errcode = '22023';
  end if;

  insert into public.house_promotion_events (event_id, game_id, placement, event_type)
  select p_event_id, game.id, p_placement, p_event_type
  from public.published_games as game
  where game.id = p_game_id
    and game.is_published = true
    and game.archived_at is null
    and game.license_status = 'signed'
  on conflict (event_id) do nothing;

  get diagnostics inserted_rows = row_count;
  if inserted_rows = 1 then
    return true;
  end if;

  return exists (
    select 1
    from public.house_promotion_events as event
    where event.event_id = p_event_id
      and event.game_id = p_game_id
  );
end;
$$;

revoke all on function public.record_house_promotion_event(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_house_promotion_event(uuid, uuid, text, text) to service_role;
revoke all on function public.create_published_game_with_version(jsonb) from public, anon, authenticated;
grant execute on function public.create_published_game_with_version(jsonb) to service_role;
revoke all on function public.publish_published_game_version(uuid, uuid, text, text, date, text, text) from public, anon, authenticated;
grant execute on function public.publish_published_game_version(uuid, uuid, text, text, date, text, text) to service_role;
