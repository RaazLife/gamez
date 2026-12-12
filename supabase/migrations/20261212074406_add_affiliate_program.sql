alter table public.account_roles
  drop constraint if exists account_roles_role_check;

alter table public.account_roles
  add constraint account_roles_role_check
  check (role in ('player', 'developer', 'affiliate', 'admin'));

alter table public.account_profiles
  drop constraint if exists account_profiles_role_check,
  drop constraint if exists account_profiles_player_username_check;

alter table public.account_profiles
  add constraint account_profiles_role_check
  check (role in ('player', 'developer', 'affiliate')),
  add constraint account_profiles_player_username_check check (
    (role = 'player' and (username is null or (username = lower(username) and username ~ '^[a-z0-9_]{3,20}$')))
    or (role in ('developer', 'affiliate') and username is null)
  );

alter table public.account_auth_activity
  drop constraint if exists account_auth_activity_role_check;

alter table public.account_auth_activity
  add constraint account_auth_activity_role_check
  check (role in ('player', 'developer', 'affiliate'));

create table if not exists public.affiliate_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists affiliate_profiles_status_created_idx
  on public.affiliate_profiles (status, created_at desc);

alter table public.affiliate_profiles enable row level security;
revoke all on public.affiliate_profiles from public, anon, authenticated;
grant all on public.affiliate_profiles to service_role;

create table if not exists public.affiliate_api_keys (
  id uuid primary key default gen_random_uuid(),
  affiliate_user_id uuid not null references public.affiliate_profiles (user_id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  key_hash text not null unique check (key_hash ~ '^[a-f0-9]{64}$'),
  key_prefix text not null check (key_prefix ~ '^ptx_aff_[A-Za-z0-9_-]{8}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists affiliate_api_keys_owner_created_idx
  on public.affiliate_api_keys (affiliate_user_id, created_at desc);
create index if not exists affiliate_api_keys_active_owner_idx
  on public.affiliate_api_keys (affiliate_user_id)
  where revoked_at is null;

alter table public.affiliate_api_keys enable row level security;
revoke all on public.affiliate_api_keys from public, anon, authenticated;
grant all on public.affiliate_api_keys to service_role;

create table if not exists public.affiliate_api_rate_limits (
  affiliate_user_id uuid primary key references public.affiliate_profiles (user_id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0)
);

alter table public.affiliate_api_rate_limits enable row level security;
revoke all on public.affiliate_api_rate_limits from public, anon, authenticated;
grant all on public.affiliate_api_rate_limits to service_role;

create or replace function public.consume_affiliate_api_rate_limit(
  p_affiliate_user_id uuid,
  p_max_requests integer default 120
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  window_at timestamptz := pg_catalog.date_trunc('minute', pg_catalog.clock_timestamp());
  request_total integer;
begin
  if p_affiliate_user_id is null or p_max_requests is null or p_max_requests < 1 or p_max_requests > 10000 then
    raise exception 'Invalid affiliate API rate-limit request' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.affiliate_profiles as profile
    where profile.user_id = p_affiliate_user_id
      and profile.status = 'active'
  ) then
    raise exception 'Affiliate account is not active' using errcode = 'P0002';
  end if;

  insert into public.affiliate_api_rate_limits as current_limit (
    affiliate_user_id, window_started_at, request_count
  ) values (
    p_affiliate_user_id, window_at, 1
  )
  on conflict (affiliate_user_id) do update
  set request_count = case
        when current_limit.window_started_at = excluded.window_started_at
          then case
            when current_limit.request_count >= p_max_requests + 1 then p_max_requests + 1
            else current_limit.request_count + 1
          end
        when current_limit.window_started_at < excluded.window_started_at
          then 1
        else current_limit.request_count
      end,
      window_started_at = case
        when current_limit.window_started_at < excluded.window_started_at then excluded.window_started_at
        else current_limit.window_started_at
      end
  returning request_count into request_total;

  return request_total;
end;
$$;

revoke all on function public.consume_affiliate_api_rate_limit(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_affiliate_api_rate_limit(uuid, integer) to service_role;

create or replace function public.create_affiliate_api_key(
  p_affiliate_user_id uuid,
  p_name text,
  p_key_hash text,
  p_key_prefix text
)
returns table (id uuid, name text, key_prefix text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_row public.affiliate_profiles;
  created_row public.affiliate_api_keys;
  active_key_count integer;
  now_at timestamptz := pg_catalog.clock_timestamp();
begin
  if p_affiliate_user_id is null
    or p_name is null or pg_catalog.char_length(pg_catalog.btrim(p_name)) < 2 or pg_catalog.char_length(p_name) > 60
    or p_key_hash is null or p_key_hash !~ '^[a-f0-9]{64}$'
    or p_key_prefix is null or p_key_prefix !~ '^ptx_aff_[A-Za-z0-9_-]{8}$' then
    raise exception 'Invalid affiliate API key request' using errcode = '22023';
  end if;

  select profile.* into profile_row
  from public.affiliate_profiles as profile
  where profile.user_id = p_affiliate_user_id
    and profile.status = 'active'
  for update;

  if not found then
    raise exception 'Affiliate account is not active' using errcode = 'P0002';
  end if;

  select pg_catalog.count(*)::integer into active_key_count
  from public.affiliate_api_keys as api_key
  where api_key.affiliate_user_id = p_affiliate_user_id
    and api_key.revoked_at is null;

  if active_key_count >= 5 then
    raise exception 'Affiliate API key limit reached' using errcode = 'P0001';
  end if;

  insert into public.affiliate_api_keys (
    affiliate_user_id, name, key_hash, key_prefix, created_at
  ) values (
    p_affiliate_user_id, pg_catalog.btrim(p_name), p_key_hash, p_key_prefix, now_at
  )
  returning * into created_row;

  return query select created_row.id, created_row.name, created_row.key_prefix, created_row.created_at;
end;
$$;

revoke all on function public.create_affiliate_api_key(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.create_affiliate_api_key(uuid, text, text, text) to service_role;

create table if not exists public.affiliate_game_permissions (
  game_id uuid primary key references public.published_games (id) on delete cascade,
  developer_user_id uuid not null references auth.users (id) on delete cascade,
  terms_reference text not null check (char_length(btrim(terms_reference)) between 3 and 160),
  terms_signed_at timestamptz not null,
  external_embed_allowed boolean not null,
  affiliate_distribution_allowed boolean not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint affiliate_game_permissions_explicit_consent_check
    check (external_embed_allowed and affiliate_distribution_allowed)
);

create or replace function public.enforce_affiliate_game_permission_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.published_games as game
    where game.id = new.game_id
      and game.developer_user_id = new.developer_user_id
  ) then
    raise exception 'Affiliate permission must match the current published-game developer' using errcode = '23503';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_affiliate_game_permission_owner() from public, anon, authenticated;
grant execute on function public.enforce_affiliate_game_permission_owner() to service_role;

drop trigger if exists enforce_affiliate_game_permission_owner on public.affiliate_game_permissions;
create trigger enforce_affiliate_game_permission_owner
  before insert or update of game_id, developer_user_id on public.affiliate_game_permissions
  for each row execute function public.enforce_affiliate_game_permission_owner();

create or replace function public.revoke_affiliate_permissions_after_owner_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.developer_user_id is distinct from old.developer_user_id then
    update public.affiliate_game_permissions as permission
    set revoked_at = coalesce(permission.revoked_at, pg_catalog.clock_timestamp()),
        updated_at = pg_catalog.clock_timestamp()
    where permission.game_id = new.id
      and permission.revoked_at is null;
  end if;

  return new;
end;
$$;

revoke all on function public.revoke_affiliate_permissions_after_owner_change() from public, anon, authenticated;
grant execute on function public.revoke_affiliate_permissions_after_owner_change() to service_role;

drop trigger if exists revoke_affiliate_permissions_after_owner_change on public.published_games;
create trigger revoke_affiliate_permissions_after_owner_change
  after update of developer_user_id on public.published_games
  for each row
  when (old.developer_user_id is distinct from new.developer_user_id)
  execute function public.revoke_affiliate_permissions_after_owner_change();

create index if not exists affiliate_game_permissions_active_idx
  on public.affiliate_game_permissions (game_id)
  where revoked_at is null and external_embed_allowed = true and affiliate_distribution_allowed = true;

alter table public.affiliate_game_permissions enable row level security;
revoke all on public.affiliate_game_permissions from public, anon, authenticated;
grant all on public.affiliate_game_permissions to service_role;

comment on table public.affiliate_game_permissions is
  'Private per-title evidence of explicit signed developer consent for external affiliate embedding and distribution. A row must only be created after verifying signed terms; ordinary PlayThox publication permission is not sufficient.';
comment on column public.affiliate_game_permissions.terms_reference is
  'Private reference to the signed title-specific affiliate/embed terms. Never returned by affiliate APIs.';
