-- Extend player checkpoints with bounded named slots and explicit state versions.
ALTER TABLE public.player_game_sessions
  ADD COLUMN IF NOT EXISTS slot_key text NOT NULL DEFAULT 'default',
  ADD COLUMN IF NOT EXISTS state_version integer NOT NULL DEFAULT 1;

DO $$
DECLARE
  primary_key_name text;
BEGIN
  SELECT constraint_row.conname INTO primary_key_name
  FROM pg_catalog.pg_constraint AS constraint_row
  WHERE constraint_row.conrelid = 'public.player_game_sessions'::regclass
    AND constraint_row.contype = 'p';

  IF primary_key_name IS NOT NULL THEN
    EXECUTE pg_catalog.format('ALTER TABLE public.player_game_sessions DROP CONSTRAINT %I', primary_key_name);
  END IF;

  ALTER TABLE public.player_game_sessions
    ADD CONSTRAINT player_game_sessions_pkey PRIMARY KEY (user_id, game_slug, slot_key);

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.player_game_sessions'::regclass
      AND conname = 'player_game_sessions_slot_key_check'
  ) THEN
    ALTER TABLE public.player_game_sessions
      ADD CONSTRAINT player_game_sessions_slot_key_check
      CHECK (slot_key ~ '^[a-z0-9][a-z0-9_-]{0,31}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.player_game_sessions'::regclass
      AND conname = 'player_game_sessions_state_version_check'
  ) THEN
    ALTER TABLE public.player_game_sessions
      ADD CONSTRAINT player_game_sessions_state_version_check
      CHECK (state_version BETWEEN 1 AND 2147483647);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_player_game_session_slot_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  slot_count integer;
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW.user_id = OLD.user_id
    AND NEW.game_slug = OLD.game_slug
    AND NEW.slot_key = OLD.slot_key THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(NEW.user_id::text || ':' || NEW.game_slug, 0)
  );

  IF EXISTS (
    SELECT 1
    FROM public.player_game_sessions AS session
    WHERE session.user_id = NEW.user_id
      AND session.game_slug = NEW.game_slug
      AND session.slot_key = NEW.slot_key
  ) THEN
    RETURN NEW;
  END IF;

  SELECT pg_catalog.count(*)::integer INTO slot_count
  FROM public.player_game_sessions AS session
  WHERE session.user_id = NEW.user_id
    AND session.game_slug = NEW.game_slug;

  IF slot_count >= 16 THEN
    RAISE EXCEPTION 'PLAYER_SAVE_SLOT_LIMIT' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS player_game_sessions_slot_limit ON public.player_game_sessions;
CREATE TRIGGER player_game_sessions_slot_limit
  BEFORE INSERT OR UPDATE ON public.player_game_sessions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_player_game_session_slot_limit();

-- Achievement records are private account data. Only the identifier and unlock time
-- are stored; developer-provided labels, descriptions, and player attributes are not.
CREATE TABLE IF NOT EXISTS public.player_game_achievements (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  game_slug text NOT NULL CHECK (char_length(game_slug) BETWEEN 1 AND 120 AND game_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  achievement_key text NOT NULL CHECK (achievement_key ~ '^[a-z0-9][a-z0-9._-]{0,47}$'),
  unlocked_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (user_id, game_slug, achievement_key)
);

CREATE INDEX IF NOT EXISTS player_game_achievements_user_time_idx
  ON public.player_game_achievements (user_id, unlocked_at DESC);

ALTER TABLE public.player_game_achievements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_game_achievements FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.player_game_achievements TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_player_game_achievement_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  achievement_count integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(NEW.user_id::text || ':' || NEW.game_slug || ':achievements', 0)
  );

  IF EXISTS (
    SELECT 1
    FROM public.player_game_achievements AS achievement
    WHERE achievement.user_id = NEW.user_id
      AND achievement.game_slug = NEW.game_slug
      AND achievement.achievement_key = NEW.achievement_key
  ) THEN
    RETURN NEW;
  END IF;

  SELECT pg_catalog.count(*)::integer INTO achievement_count
  FROM public.player_game_achievements AS achievement
  WHERE achievement.user_id = NEW.user_id
    AND achievement.game_slug = NEW.game_slug;

  IF achievement_count >= 200 THEN
    RAISE EXCEPTION 'PLAYER_ACHIEVEMENT_LIMIT' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS player_game_achievements_limit ON public.player_game_achievements;
CREATE TRIGGER player_game_achievements_limit
  BEFORE INSERT ON public.player_game_achievements
  FOR EACH ROW EXECUTE FUNCTION public.enforce_player_game_achievement_limit();

-- Custom game analytics are coarse daily aggregates only: no player ID, event UUID,
-- payload, IP address, user agent, or raw per-event log is retained. Aggregates expire
-- after 90 days, allow at most 32 event names per game/day, and cap each count at 10k.
CREATE TABLE IF NOT EXISTS public.game_custom_event_aggregates (
  game_id uuid NOT NULL REFERENCES public.published_games (id) ON DELETE CASCADE,
  event_key text NOT NULL CHECK (event_key ~ '^[a-z0-9][a-z0-9._-]{0,47}$'),
  event_day date NOT NULL,
  event_count integer NOT NULL DEFAULT 0 CHECK (event_count BETWEEN 1 AND 10000),
  PRIMARY KEY (game_id, event_key, event_day)
);

CREATE INDEX IF NOT EXISTS game_custom_event_aggregates_game_day_idx
  ON public.game_custom_event_aggregates (game_id, event_day DESC);

ALTER TABLE public.game_custom_event_aggregates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.game_custom_event_aggregates FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.game_custom_event_aggregates TO service_role;

CREATE OR REPLACE FUNCTION public.record_game_custom_event(p_game_id uuid, p_event_key text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  active_game_id uuid;
  current_day date := (pg_catalog.now() AT TIME ZONE 'UTC')::date;
  event_name_count integer;
  affected_rows integer;
BEGIN
  IF p_game_id IS NULL OR p_event_key IS NULL
    OR p_event_key !~ '^[a-z0-9][a-z0-9._-]{0,47}$' THEN
    RAISE EXCEPTION 'Invalid aggregate event' USING ERRCODE = '22023';
  END IF;

  SELECT game.id INTO active_game_id
  FROM public.published_games AS game
  WHERE game.id = p_game_id
    AND game.is_published = true
    AND game.archived_at IS NULL
    AND game.license_status = 'signed'
  FOR UPDATE;

  IF active_game_id IS NULL THEN
    RETURN false;
  END IF;

  DELETE FROM public.game_custom_event_aggregates AS old_event
  WHERE old_event.game_id = p_game_id
    AND old_event.event_day < current_day - 89;

  SELECT pg_catalog.count(*)::integer INTO event_name_count
  FROM public.game_custom_event_aggregates AS event
  WHERE event.game_id = p_game_id
    AND event.event_day = current_day;

  IF NOT EXISTS (
    SELECT 1 FROM public.game_custom_event_aggregates AS event
    WHERE event.game_id = p_game_id
      AND event.event_day = current_day
      AND event.event_key = p_event_key
  ) AND event_name_count >= 32 THEN
    RETURN false;
  END IF;

  INSERT INTO public.game_custom_event_aggregates (game_id, event_key, event_day, event_count)
  VALUES (p_game_id, p_event_key, current_day, 1)
  ON CONFLICT (game_id, event_key, event_day) DO UPDATE
    SET event_count = LEAST(public.game_custom_event_aggregates.event_count + 1, 10000)
    WHERE public.game_custom_event_aggregates.event_count < 10000;

  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  RETURN affected_rows = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_developer_game_custom_event_aggregates(p_developer_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'gameId', summary.game_id,
        'eventName', summary.event_key,
        'events30d', summary.event_total
      )
      ORDER BY summary.event_key
    ),
    '[]'::jsonb
  )
  FROM (
    SELECT
      event.game_id,
      event.event_key,
      pg_catalog.sum(event.event_count)::bigint AS event_total
    FROM public.game_custom_event_aggregates AS event
    JOIN public.published_games AS game ON game.id = event.game_id
    WHERE game.developer_user_id = p_developer_user_id
      AND event.event_day >= ((pg_catalog.now() AT TIME ZONE 'UTC')::date - 29)
    GROUP BY event.game_id, event.event_key
    HAVING pg_catalog.sum(event.event_count) >= 10
  ) AS summary;
$$;

REVOKE ALL ON FUNCTION public.record_game_custom_event(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_developer_game_custom_event_aggregates(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_game_custom_event(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_developer_game_custom_event_aggregates(uuid) TO service_role;

-- Preserve short-lived room membership records across brief network loss so a player
-- can rejoin with the original bearer capability and stable player ID. Stale members
-- no longer count toward a room's active capacity.
CREATE OR REPLACE FUNCTION public.join_game_multiplayer_room(
  p_game_id uuid,
  p_invite_code text,
  p_player_id uuid,
  p_player_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  room_row public.game_multiplayer_rooms;
  player_count integer;
BEGIN
  IF p_game_id IS NULL OR p_invite_code IS NULL OR p_invite_code !~ '^[A-HJ-NP-Z2-9]{8}$'
    OR p_player_id IS NULL OR p_player_token_hash IS NULL
    OR p_player_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid multiplayer room request' USING ERRCODE = '22023';
  END IF;

  SELECT room.* INTO room_row
  FROM public.game_multiplayer_rooms AS room
  WHERE room.game_id = p_game_id
    AND room.invite_code = p_invite_code
    AND room.status = 'open'
    AND room.expires_at > pg_catalog.now()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_AVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.game_multiplayer_members AS stale
  WHERE stale.room_id = room_row.id
    AND stale.last_seen_at < pg_catalog.now() - interval '2 minutes';

  SELECT pg_catalog.count(*)::integer INTO player_count
  FROM public.game_multiplayer_members AS member
  WHERE member.room_id = room_row.id
    AND member.last_seen_at >= pg_catalog.now() - interval '2 minutes';

  IF player_count >= room_row.max_players THEN
    RAISE EXCEPTION 'ROOM_FULL' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.game_multiplayer_members (room_id, player_id, token_hash)
  VALUES (room_row.id, p_player_id, p_player_token_hash);

  UPDATE public.game_multiplayer_rooms AS room
  SET expires_at = pg_catalog.now() + interval '2 hours'
  WHERE room.id = room_row.id;

  RETURN pg_catalog.jsonb_build_object(
    'roomId', room_row.id,
    'channelTopic', room_row.channel_topic,
    'maxPlayers', room_row.max_players,
    'expiresAt', pg_catalog.now() + interval '2 hours'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rejoin_game_multiplayer_member(p_player_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  room_row public.game_multiplayer_rooms;
  member_player_id uuid;
  active_peer_count integer;
BEGIN
  IF p_player_token_hash IS NULL OR p_player_token_hash !~ '^[a-f0-9]{64}$' THEN
    RETURN NULL;
  END IF;

  SELECT room.* INTO room_row
  FROM public.game_multiplayer_members AS member
  JOIN public.game_multiplayer_rooms AS room ON room.id = member.room_id
  WHERE member.token_hash = p_player_token_hash
    AND room.status = 'open'
    AND room.expires_at > pg_catalog.now()
  FOR UPDATE OF room, member;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT member.player_id INTO member_player_id
  FROM public.game_multiplayer_members AS member
  WHERE member.token_hash = p_player_token_hash;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  DELETE FROM public.game_multiplayer_members AS stale
  WHERE stale.room_id = room_row.id
    AND stale.token_hash <> p_player_token_hash
    AND stale.last_seen_at < pg_catalog.now() - interval '2 minutes';

  SELECT pg_catalog.count(*)::integer INTO active_peer_count
  FROM public.game_multiplayer_members AS peer
  WHERE peer.room_id = room_row.id
    AND peer.token_hash <> p_player_token_hash
    AND peer.last_seen_at >= pg_catalog.now() - interval '2 minutes';

  IF active_peer_count >= room_row.max_players THEN
    RETURN NULL;
  END IF;

  UPDATE public.game_multiplayer_members AS member
  SET last_seen_at = pg_catalog.now()
  WHERE member.token_hash = p_player_token_hash;

  UPDATE public.game_multiplayer_rooms AS room
  SET expires_at = pg_catalog.now() + interval '2 hours'
  WHERE room.id = room_row.id;

  RETURN pg_catalog.jsonb_build_object(
    'roomId', room_row.id,
    'code', room_row.invite_code,
    'channelTopic', room_row.channel_topic,
    'playerId', member_player_id,
    'maxPlayers', room_row.max_players,
    'expiresAt', pg_catalog.now() + interval '2 hours'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rejoin_game_multiplayer_member(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rejoin_game_multiplayer_member(text) TO service_role;
