create or replace function public.get_public_game_discovery_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with eligible_games as (
    select
      game.id,
      game.slug,
      game.title,
      game.genre,
      game.cover_url,
      game.current_version_number,
      game.created_at
    from public.published_games as game
    where game.is_published = true
      and game.archived_at is null
      and game.license_status = 'signed'
  ),
  player_totals as (
    select
      activity.game_slug,
      coalesce(sum(activity.play_count), 0)::bigint as play_count,
      count(*)::bigint as player_count,
      count(*) filter (
        where activity.last_played_at >= pg_catalog.now() - interval '30 days'
      )::bigint as active_players_30d
    from public.player_game_activity as activity
    group by activity.game_slug
  ),
  feedback_totals as (
    select
      engagement.game_id,
      count(engagement.rating)::bigint as rating_count,
      coalesce(pg_catalog.round(pg_catalog.avg(engagement.rating)::numeric, 1), 0) as average_rating,
      count(*) filter (where engagement.reaction = 'like')::bigint as likes,
      count(*) filter (
        where engagement.reaction = 'like'
          and engagement.updated_at >= pg_catalog.now() - interval '30 days'
      )::bigint as recent_likes,
      count(*) filter (
        where engagement.rating is not null
          and engagement.updated_at >= pg_catalog.now() - interval '30 days'
      )::bigint as recent_ratings
    from public.game_engagements as engagement
    group by engagement.game_id
  ),
  latest_release as (
    select version.game_id, version.version_number, version.created_at
    from public.published_game_versions as version
    join eligible_games as game
      on game.id = version.game_id
      and version.version_number = game.current_version_number
  )
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'slug', game.slug,
        'title', game.title,
        'genre', game.genre,
        'coverUrl', game.cover_url,
        'versionNumber', game.current_version_number,
        'publishedAt', game.created_at,
        'releasedAt', release.created_at,
        'playCount', coalesce(player.play_count, 0),
        'playerCount', coalesce(player.player_count, 0),
        'activePlayers30d', coalesce(player.active_players_30d, 0),
        'ratingCount', coalesce(feedback.rating_count, 0),
        'averageRating', coalesce(feedback.average_rating, 0),
        'likes', coalesce(feedback.likes, 0),
        'trendingScore',
          coalesce(player.active_players_30d, 0) * 10
          + coalesce(feedback.recent_likes, 0) * 3
          + coalesce(feedback.recent_ratings, 0) * 2,
        'isNewlyLaunched', game.created_at >= pg_catalog.now() - interval '30 days',
        'isRecentlyUpdated', coalesce(release.created_at >= pg_catalog.now() - interval '30 days', false)
      )
      order by
        coalesce(player.active_players_30d, 0) * 10
          + coalesce(feedback.recent_likes, 0) * 3
          + coalesce(feedback.recent_ratings, 0) * 2 desc,
        coalesce(player.play_count, 0) desc,
        game.created_at desc
    ),
    '[]'::jsonb
  )
  from eligible_games as game
  left join player_totals as player on player.game_slug = game.slug
  left join feedback_totals as feedback on feedback.game_id = game.id
  left join latest_release as release on release.game_id = game.id;
$$;

-- Public consumers receive aggregate activity only; player rows and launch URLs remain private.
revoke all on function public.get_public_game_discovery_stats() from public, anon, authenticated;
grant execute on function public.get_public_game_discovery_stats() to anon, authenticated, service_role;
