create table if not exists public.game_multiplayer_rooms (
  id uuid primary key,
  game_id uuid not null references public.published_games (id) on delete cascade,
  invite_code text not null unique check (invite_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  channel_topic text not null unique check (channel_topic ~ '^playthox:game-room:[a-f0-9]{64}$'),
  max_players smallint not null check (max_players between 2 and 8),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists game_multiplayer_rooms_game_expiry_idx
  on public.game_multiplayer_rooms (game_id, expires_at desc);
create index if not exists game_multiplayer_rooms_expiry_idx
  on public.game_multiplayer_rooms (expires_at);

create table if not exists public.game_multiplayer_members (
  room_id uuid not null references public.game_multiplayer_rooms (id) on delete cascade,
  player_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (room_id, player_id)
);

create index if not exists game_multiplayer_members_room_activity_idx
  on public.game_multiplayer_members (room_id, last_seen_at desc);

-- These short-lived capability records are available only to the trusted server.
-- Display names and game messages are relayed in memory and are never stored here.
alter table public.game_multiplayer_rooms enable row level security;
alter table public.game_multiplayer_members enable row level security;
revoke all on public.game_multiplayer_rooms from public, anon, authenticated;
revoke all on public.game_multiplayer_members from public, anon, authenticated;
grant all on public.game_multiplayer_rooms to service_role;
grant all on public.game_multiplayer_members to service_role;

create or replace function public.create_game_multiplayer_room(
  p_game_id uuid,
  p_room_id uuid,
  p_invite_code text,
  p_channel_topic text,
  p_player_id uuid,
  p_player_token_hash text,
  p_max_players integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.game_multiplayer_rooms;
begin
  if p_game_id is null or p_room_id is null or p_player_id is null
    or p_invite_code is null or p_invite_code !~ '^[A-HJ-NP-Z2-9]{8}$'
    or p_channel_topic is null or p_channel_topic !~ '^playthox:game-room:[a-f0-9]{64}$'
    or p_player_token_hash is null or p_player_token_hash !~ '^[a-f0-9]{64}$'
    or p_max_players is null or p_max_players < 2 or p_max_players > 8 then
    raise exception 'Invalid multiplayer room request' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.published_games as game
    where game.id = p_game_id
      and game.is_published = true
      and game.archived_at is null
      and game.license_status = 'signed'
  ) then
    raise exception 'Game is unavailable for multiplayer' using errcode = 'P0001';
  end if;

  delete from public.game_multiplayer_rooms as expired
  where expired.expires_at <= pg_catalog.now();

  insert into public.game_multiplayer_rooms (
    id, game_id, invite_code, channel_topic, max_players, expires_at
  ) values (
    p_room_id,
    p_game_id,
    p_invite_code,
    p_channel_topic,
    p_max_players,
    pg_catalog.now() + interval '2 hours'
  )
  returning * into room_row;

  insert into public.game_multiplayer_members (room_id, player_id, token_hash)
  values (room_row.id, p_player_id, p_player_token_hash);

  return pg_catalog.jsonb_build_object(
    'roomId', room_row.id,
    'channelTopic', room_row.channel_topic,
    'maxPlayers', room_row.max_players,
    'expiresAt', room_row.expires_at
  );
end;
$$;

create or replace function public.join_game_multiplayer_room(
  p_game_id uuid,
  p_invite_code text,
  p_player_id uuid,
  p_player_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.game_multiplayer_rooms;
  player_count integer;
begin
  if p_game_id is null or p_invite_code is null or p_invite_code !~ '^[A-HJ-NP-Z2-9]{8}$'
    or p_player_id is null or p_player_token_hash is null
    or p_player_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid multiplayer room request' using errcode = '22023';
  end if;

  select room.* into room_row
  from public.game_multiplayer_rooms as room
  where room.game_id = p_game_id
    and room.invite_code = p_invite_code
    and room.status = 'open'
    and room.expires_at > pg_catalog.now()
  for update;

  if not found then
    raise exception 'ROOM_NOT_AVAILABLE' using errcode = 'P0001';
  end if;

  delete from public.game_multiplayer_members as stale
  where stale.room_id = room_row.id
    and stale.last_seen_at < pg_catalog.now() - interval '2 minutes';

  select pg_catalog.count(*) into player_count
  from public.game_multiplayer_members as member
  where member.room_id = room_row.id;

  if player_count >= room_row.max_players then
    raise exception 'ROOM_FULL' using errcode = 'P0001';
  end if;

  insert into public.game_multiplayer_members (room_id, player_id, token_hash)
  values (room_row.id, p_player_id, p_player_token_hash);

  update public.game_multiplayer_rooms as room
  set expires_at = pg_catalog.now() + interval '2 hours'
  where room.id = room_row.id;

  return pg_catalog.jsonb_build_object(
    'roomId', room_row.id,
    'channelTopic', room_row.channel_topic,
    'maxPlayers', room_row.max_players,
    'expiresAt', pg_catalog.now() + interval '2 hours'
  );
end;
$$;

create or replace function public.touch_game_multiplayer_member(p_player_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_room_id uuid;
begin
  if p_player_token_hash is null or p_player_token_hash !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  select member.room_id into member_room_id
  from public.game_multiplayer_members as member
  join public.game_multiplayer_rooms as room on room.id = member.room_id
  where member.token_hash = p_player_token_hash
    and room.status = 'open'
    and room.expires_at > pg_catalog.now();

  if member_room_id is null then
    return false;
  end if;

  update public.game_multiplayer_members
  set last_seen_at = pg_catalog.now()
  where token_hash = p_player_token_hash;

  update public.game_multiplayer_rooms
  set expires_at = pg_catalog.now() + interval '2 hours'
  where id = member_room_id;

  return true;
end;
$$;

create or replace function public.leave_game_multiplayer_member(p_player_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_room_id uuid;
begin
  if p_player_token_hash is null or p_player_token_hash !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  select member.room_id into member_room_id
  from public.game_multiplayer_members as member
  where member.token_hash = p_player_token_hash;

  if member_room_id is null then
    return false;
  end if;

  perform 1
  from public.game_multiplayer_rooms as room
  where room.id = member_room_id
  for update;

  if not found then
    return false;
  end if;

  delete from public.game_multiplayer_members
  where token_hash = p_player_token_hash;

  if not exists (
    select 1 from public.game_multiplayer_members as member
    where member.room_id = member_room_id
  ) then
    delete from public.game_multiplayer_rooms where id = member_room_id;
  end if;

  return true;
end;
$$;

create or replace function public.can_access_game_multiplayer_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.game_multiplayer_rooms as room
    where room.channel_topic = p_topic
      and room.status = 'open'
      and room.expires_at > pg_catalog.now()
  );
$$;

revoke all on function public.create_game_multiplayer_room(uuid, uuid, text, text, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.join_game_multiplayer_room(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.touch_game_multiplayer_member(text) from public, anon, authenticated;
revoke all on function public.leave_game_multiplayer_member(text) from public, anon, authenticated;
revoke all on function public.can_access_game_multiplayer_channel(text) from public, anon, authenticated;
grant execute on function public.create_game_multiplayer_room(uuid, uuid, text, text, uuid, text, integer) to service_role;
grant execute on function public.join_game_multiplayer_room(uuid, text, uuid, text) to service_role;
grant execute on function public.touch_game_multiplayer_member(text) to service_role;
grant execute on function public.leave_game_multiplayer_member(text) to service_role;
grant execute on function public.can_access_game_multiplayer_channel(text) to anon, authenticated, service_role;

-- The topic includes a 256-bit random capability and is returned only to the trusted
-- PlayThox parent frame. Realtime refuses private subscriptions and broadcasts for
-- unknown, closed, or expired rooms; table contents remain service-role-only.
drop policy if exists "PlayThox multiplayer room members can receive realtime" on realtime.messages;
create policy "PlayThox multiplayer room members can receive realtime"
  on realtime.messages
  for select
  to anon, authenticated
  using (public.can_access_game_multiplayer_channel(realtime.topic()));

drop policy if exists "PlayThox multiplayer room members can broadcast realtime" on realtime.messages;
create policy "PlayThox multiplayer room members can broadcast realtime"
  on realtime.messages
  for insert
  to anon, authenticated
  with check (public.can_access_game_multiplayer_channel(realtime.topic()));
