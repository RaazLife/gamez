alter table public.account_profiles
  add column if not exists username text,
  add column if not exists avatar_id text not null default 'spark',
  add column if not exists cover_id text not null default 'aurora';

-- Give existing player accounts a stable, editable handle without exposing
-- auth metadata or creating collisions from reused email prefixes.
update public.account_profiles
set username = 'player_' || substr(replace(user_id::text, '-', ''), 1, 12)
where role = 'player'
  and username is null;

alter table public.account_profiles
  drop constraint if exists account_profiles_player_username_check,
  drop constraint if exists account_profiles_avatar_id_check,
  drop constraint if exists account_profiles_cover_id_check;

alter table public.account_profiles
  add constraint account_profiles_player_username_check check (
    (role = 'player' and (username is null or (username = lower(username) and username ~ '^[a-z0-9_]{3,20}$')))
    or (role = 'developer' and username is null)
  ),
  add constraint account_profiles_avatar_id_check check (
    avatar_id in ('spark', 'fox', 'owl', 'bot', 'cat', 'trophy', 'rocket', 'gamepad')
  ),
  add constraint account_profiles_cover_id_check check (
    cover_id in ('aurora', 'sunset', 'summit', 'arcade', 'forest', 'moonlit')
  );

create unique index if not exists account_profiles_player_username_lower_uidx
  on public.account_profiles (lower(username))
  where role = 'player';

comment on column public.account_profiles.username is
  'Unique public player handle; sensitive account details remain private.';
comment on column public.account_profiles.avatar_id is
  'Player-selected first-party avatar preset. Defaults to spark.';
comment on column public.account_profiles.cover_id is
  'Player-selected first-party profile cover preset. Defaults to aurora.';
