create table if not exists public.player_game_sessions (
  user_id uuid not null references auth.users (id) on delete cascade,
  game_slug text not null check (char_length(game_slug) between 1 and 120 and game_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  state jsonb not null check (jsonb_typeof(state) = 'object' and pg_column_size(state) <= 65536),
  score integer not null default 0 check (score >= 0),
  played_seconds integer not null default 0 check (played_seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_slug)
);

alter table public.player_game_sessions enable row level security;

revoke all on public.player_game_sessions from public, anon;
grant select, insert, update, delete on public.player_game_sessions to authenticated;

drop policy if exists "Players manage their own game sessions" on public.player_game_sessions;
create policy "Players manage their own game sessions"
  on public.player_game_sessions
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
