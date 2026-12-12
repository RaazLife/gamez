create table if not exists public.developer_api_integrations (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  allowed_origins text[] not null check (cardinality(allowed_origins) between 1 and 10),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists developer_api_integrations_owner_created_idx
  on public.developer_api_integrations (owner_user_id, created_at desc);

create table if not exists public.developer_api_keys (
  id uuid primary key default gen_random_uuid(),
  integration_id uuid not null references public.developer_api_integrations (id) on delete cascade,
  key_type text not null check (key_type in ('publishable', 'secret')),
  key_hash text not null unique check (key_hash ~ '^[a-f0-9]{64}$'),
  key_prefix text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  check (
    (key_type = 'publishable' and key_prefix ~ '^ptx_pub_[A-Za-z0-9_-]{8}$')
    or (key_type = 'secret' and key_prefix ~ '^ptx_sec_[A-Za-z0-9_-]{8}$')
  )
);

create unique index if not exists developer_api_keys_one_active_type_idx
  on public.developer_api_keys (integration_id, key_type)
  where revoked_at is null;
create index if not exists developer_api_keys_integration_created_idx
  on public.developer_api_keys (integration_id, created_at desc);

create table if not exists public.developer_api_rate_limits (
  integration_id uuid primary key references public.developer_api_integrations (id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0)
);

alter table public.developer_api_integrations enable row level security;
alter table public.developer_api_keys enable row level security;
alter table public.developer_api_rate_limits enable row level security;

revoke all on public.developer_api_integrations from public, anon, authenticated;
revoke all on public.developer_api_keys from public, anon, authenticated;
revoke all on public.developer_api_rate_limits from public, anon, authenticated;
grant all on public.developer_api_integrations to service_role;
grant all on public.developer_api_keys to service_role;
grant all on public.developer_api_rate_limits to service_role;

create or replace function public.rotate_developer_api_key(
  p_integration_id uuid,
  p_owner_user_id uuid,
  p_key_type text,
  p_key_hash text,
  p_key_prefix text
)
returns table (id uuid, key_type text, key_prefix text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  integration_row public.developer_api_integrations;
  created_row public.developer_api_keys;
  now_at timestamptz := pg_catalog.clock_timestamp();
begin
  if p_integration_id is null or p_owner_user_id is null
    or p_key_type is null or p_key_type not in ('publishable', 'secret')
    or p_key_hash is null or p_key_hash !~ '^[a-f0-9]{64}$'
    or p_key_prefix is null
    or (p_key_type = 'publishable' and p_key_prefix !~ '^ptx_pub_[A-Za-z0-9_-]{8}$')
    or (p_key_type = 'secret' and p_key_prefix !~ '^ptx_sec_[A-Za-z0-9_-]{8}$') then
    raise exception 'Invalid developer API key request' using errcode = '22023';
  end if;

  select integration.* into integration_row
  from public.developer_api_integrations as integration
  where integration.id = p_integration_id
    and integration.owner_user_id = p_owner_user_id
    and integration.status = 'active'
  for update;

  if not found then
    raise exception 'Integration not found' using errcode = 'P0002';
  end if;

  update public.developer_api_keys as existing_key
  set revoked_at = now_at
  where existing_key.integration_id = p_integration_id
    and existing_key.key_type = p_key_type
    and existing_key.revoked_at is null;

  insert into public.developer_api_keys (
    integration_id, key_type, key_hash, key_prefix, created_at
  ) values (
    p_integration_id, p_key_type, p_key_hash, p_key_prefix, now_at
  )
  returning * into created_row;

  return query select created_row.id, created_row.key_type, created_row.key_prefix, created_row.created_at;
end;
$$;

revoke all on function public.rotate_developer_api_key(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.rotate_developer_api_key(uuid, uuid, text, text, text) to service_role;

create or replace function public.consume_developer_api_rate_limit(
  p_integration_id uuid,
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
  if p_integration_id is null or p_max_requests is null or p_max_requests < 1 or p_max_requests > 10000 then
    raise exception 'Invalid developer API rate-limit request' using errcode = '22023';
  end if;

  insert into public.developer_api_rate_limits as current_limit (
    integration_id, window_started_at, request_count
  ) values (
    p_integration_id, window_at, 1
  )
  on conflict (integration_id) do update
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

revoke all on function public.consume_developer_api_rate_limit(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_developer_api_rate_limit(uuid, integer) to service_role;
