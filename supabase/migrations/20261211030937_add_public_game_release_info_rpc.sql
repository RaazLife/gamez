create or replace function public.get_public_game_release_info(p_game_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select pg_catalog.jsonb_build_object(
      'versionNumber', game.current_version_number,
      'releasedAt', release.created_at
    )
    from public.published_games as game
    left join lateral (
      select version.created_at
      from public.published_game_versions as version
      where version.game_id = game.id
        and version.version_number = game.current_version_number
      limit 1
    ) as release on true
    where game.slug = p_game_slug
      and game.is_published = true
      and game.archived_at is null
      and game.license_status = 'signed'
    limit 1
  );
$$;

-- Expose only the current public release number and its publication timestamp.
-- The release-history table, launch URLs, and review evidence stay private.
revoke all on function public.get_public_game_release_info(text) from public, anon, authenticated;
grant execute on function public.get_public_game_release_info(text) to anon, authenticated, service_role;
