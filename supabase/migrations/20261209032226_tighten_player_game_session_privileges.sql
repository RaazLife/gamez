revoke all on table public.player_game_sessions from public, anon, authenticated;
grant select, insert, update, delete on table public.player_game_sessions to authenticated;
