alter table public.account_profiles
  add column if not exists leaderboard_opt_in boolean not null default false;

comment on column public.account_profiles.leaderboard_opt_in is
  'Players explicitly opt in before their username, selected avatar, and active-day total appear on the public leaderboard.';

create table if not exists public.player_play_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  play_date date not null,
  first_played_at timestamptz not null default now(),
  primary key (user_id, play_date)
);

create index if not exists player_play_days_date_idx
  on public.player_play_days (play_date desc);

alter table public.player_play_days enable row level security;
revoke all on public.player_play_days from public, anon, authenticated;
grant all on public.player_play_days to service_role;

-- Streaks and the public board count one active day per confirmed player per
-- UTC calendar day. The client cannot choose or backdate the day being recorded.
create or replace function public.record_player_game_play(p_user_id uuid, p_game_slug text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_user_id is null
    or p_game_slug is null
    or pg_catalog.char_length(p_game_slug) > 120
    or p_game_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Invalid player game play event' using errcode = '22023';
  end if;

  insert into public.player_game_activity (user_id, game_slug, play_count, first_played_at, last_played_at)
  values (p_user_id, p_game_slug, 1, v_now, v_now)
  on conflict (user_id, game_slug) do update
    set play_count = least(public.player_game_activity.play_count::bigint + 1, 2147483647)::integer,
        last_played_at = excluded.last_played_at;

  insert into public.player_play_days (user_id, play_date, first_played_at)
  values (p_user_id, (v_now at time zone 'UTC')::date, v_now)
  on conflict (user_id, play_date) do nothing;
end;
$$;

revoke all on function public.record_player_game_play(uuid, text) from public, anon, authenticated;
grant execute on function public.record_player_game_play(uuid, text) to service_role;

create or replace function public.get_player_streak_summary(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with settings as (
    select (pg_catalog.now() at time zone 'UTC')::date as today
  ),
  user_days as (
    select
      activity.play_date,
      activity.play_date - pg_catalog.row_number() over (order by activity.play_date)::integer as streak_group
    from public.player_play_days as activity
    where activity.user_id = p_user_id
  ),
  streaks as (
    select
      pg_catalog.max(user_days.play_date) as end_date,
      pg_catalog.count(*)::integer as day_count
    from user_days
    group by user_days.streak_group
  ),
  recent_days as (
    select
      series.day::date as play_date,
      activity.play_date is not null as played
    from settings
    cross join pg_catalog.generate_series(settings.today - 27, settings.today, interval '1 day') as series(day)
    left join public.player_play_days as activity
      on activity.user_id = p_user_id
      and activity.play_date = series.day::date
  )
  select pg_catalog.jsonb_build_object(
    'currentStreak', coalesce((
      select streaks.day_count
      from streaks
      cross join settings
      where streaks.end_date >= settings.today - 1
        and streaks.end_date <= settings.today
      order by streaks.end_date desc
      limit 1
    ), 0),
    'bestStreak', coalesce((select pg_catalog.max(streaks.day_count) from streaks), 0),
    'activeDays', coalesce((select pg_catalog.count(*) from user_days), 0),
    'lastActiveDate', (select pg_catalog.max(user_days.play_date) from user_days),
    'todayPlayed', exists (
      select 1
      from public.player_play_days as activity
      cross join settings
      where activity.user_id = p_user_id
        and activity.play_date = settings.today
    ),
    'utcToday', (select settings.today from settings),
    'recentDays', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('date', recent_days.play_date, 'played', recent_days.played)
        order by recent_days.play_date
      )
      from recent_days
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.get_player_streak_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_player_streak_summary(uuid) to service_role;

create or replace function public.get_public_player_leaderboard()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with eligible_players as (
    select
      profile.user_id,
      profile.username,
      profile.avatar_id,
      pg_catalog.count(activity.play_date)::bigint as active_days
    from public.account_profiles as profile
    join public.account_roles as role
      on role.user_id = profile.user_id
      and role.role = 'player'
    join public.player_play_days as activity
      on activity.user_id = profile.user_id
    where profile.role = 'player'
      and profile.leaderboard_opt_in = true
      and profile.username is not null
    group by profile.user_id, profile.username, profile.avatar_id
  ),
  ranked_players as (
    select
      pg_catalog.rank() over (order by eligible_players.active_days desc)::integer as player_rank,
      eligible_players.username,
      eligible_players.avatar_id,
      eligible_players.active_days
    from eligible_players
  ),
  top_players as (
    select *
    from ranked_players
    order by player_rank, pg_catalog.lower(username)
    limit 100
  )
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'rank', top_players.player_rank,
        'username', top_players.username,
        'avatarId', top_players.avatar_id,
        'activeDays', top_players.active_days
      )
      order by top_players.player_rank, pg_catalog.lower(top_players.username)
    ),
    '[]'::jsonb
  )
  from top_players;
$$;

-- This RPC exposes only the explicitly opted-in public handle, preset avatar,
-- active-day total, and rank. Account IDs and private contact details stay hidden.
revoke all on function public.get_public_player_leaderboard() from public, anon, authenticated;
grant execute on function public.get_public_player_leaderboard() to anon, authenticated, service_role;
