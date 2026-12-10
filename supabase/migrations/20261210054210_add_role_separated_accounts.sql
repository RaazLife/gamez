create table if not exists public.account_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('player', 'developer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.account_roles enable row level security;
revoke all on public.account_roles from public, anon, authenticated;
grant all on public.account_roles to service_role;

-- Preserve existing developer applications as developer-only accounts and keep
-- existing accounts usable as players until an admin email is authenticated.
insert into public.account_roles (user_id, role)
select
  account.id,
  case when developer.user_id is not null then 'developer' else 'player' end
from auth.users as account
left join public.developer_profiles as developer on developer.user_id = account.id
on conflict (user_id) do nothing;

-- Player saves are now read and written by role-checked server routes. Remove
-- direct table access so another account type cannot bypass those checks with
-- the Supabase browser client.
alter table public.player_game_sessions enable row level security;
drop policy if exists "Players manage their own game sessions" on public.player_game_sessions;
revoke all on public.player_game_sessions from public, anon, authenticated;
grant all on public.player_game_sessions to service_role;
