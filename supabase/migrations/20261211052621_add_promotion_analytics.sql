create table if not exists public.house_promotion_events (
  event_id uuid primary key,
  game_id uuid not null references public.published_games (id) on delete cascade,
  placement text not null check (placement in (
    'after-frame',
    'sidebar',
    'in-frame-level-end',
    'in-frame-pause',
    'in-frame-user-requested'
  )),
  event_type text not null check (event_type in ('impression', 'click')),
  occurred_at timestamptz not null default now()
);

create index if not exists house_promotion_events_game_time_idx
  on public.house_promotion_events (game_id, occurred_at desc);

create index if not exists house_promotion_events_time_idx
  on public.house_promotion_events (occurred_at desc);

-- Event UUIDs provide retry deduplication only. The event log stores the promoted
-- game, placement, event kind, and timestamp—not a player ID, IP, user agent, or ad ID.
alter table public.house_promotion_events enable row level security;
revoke all on public.house_promotion_events from public, anon, authenticated;
grant all on public.house_promotion_events to service_role;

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
      'in-frame-user-requested'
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

create or replace function public.get_developer_game_analytics(p_developer_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with owned_games as (
    select game.id, game.slug
    from public.published_games as game
    where game.developer_user_id = p_developer_user_id
  ),
  player_totals as (
    select
      game.id as game_id,
      coalesce(sum(activity.play_count), 0)::bigint as recorded_starts,
      count(activity.user_id)::bigint as registered_players,
      count(*) filter (
        where activity.last_played_at >= pg_catalog.now() - interval '30 days'
      )::bigint as active_players_30d
    from owned_games as game
    left join public.player_game_activity as activity on activity.game_slug = game.slug
    group by game.id
  ),
  promotion_totals as (
    select
      event.game_id,
      count(*) filter (where event.event_type = 'impression')::bigint as impressions,
      count(*) filter (where event.event_type = 'click')::bigint as clicks,
      count(*) filter (
        where event.event_type = 'impression'
          and event.occurred_at >= pg_catalog.now() - interval '30 days'
      )::bigint as impressions_30d,
      count(*) filter (
        where event.event_type = 'click'
          and event.occurred_at >= pg_catalog.now() - interval '30 days'
      )::bigint as clicks_30d
    from public.house_promotion_events as event
    join owned_games as game on game.id = event.game_id
    group by event.game_id
  )
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'gameId', game.id,
        'recordedStarts', coalesce(plays.recorded_starts, 0),
        'registeredPlayers', coalesce(plays.registered_players, 0),
        'activePlayers30d', coalesce(plays.active_players_30d, 0),
        'housePromotionImpressions', coalesce(promotions.impressions, 0),
        'housePromotionClicks', coalesce(promotions.clicks, 0),
        'housePromotionImpressions30d', coalesce(promotions.impressions_30d, 0),
        'housePromotionClicks30d', coalesce(promotions.clicks_30d, 0)
      )
      order by game.slug
    ),
    '[]'::jsonb
  )
  from owned_games as game
  left join player_totals as plays on plays.game_id = game.id
  left join promotion_totals as promotions on promotions.game_id = game.id;
$$;

create or replace function public.get_admin_house_promotion_summary()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'impressions', count(*) filter (where event.event_type = 'impression'),
    'clicks', count(*) filter (where event.event_type = 'click'),
    'impressions30d', count(*) filter (
      where event.event_type = 'impression'
        and event.occurred_at >= pg_catalog.now() - interval '30 days'
    ),
    'clicks30d', count(*) filter (
      where event.event_type = 'click'
        and event.occurred_at >= pg_catalog.now() - interval '30 days'
    ),
    'promotedGames', count(distinct event.game_id) filter (where event.event_type = 'impression')
  )
  from public.house_promotion_events as event;
$$;

revoke all on function public.record_house_promotion_event(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.get_developer_game_analytics(uuid) from public, anon, authenticated;
revoke all on function public.get_admin_house_promotion_summary() from public, anon, authenticated;
grant execute on function public.record_house_promotion_event(uuid, uuid, text, text) to service_role;
grant execute on function public.get_developer_game_analytics(uuid) to service_role;
grant execute on function public.get_admin_house_promotion_summary() to service_role;
