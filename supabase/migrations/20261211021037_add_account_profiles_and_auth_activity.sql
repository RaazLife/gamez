create table if not exists public.account_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('player', 'developer')),
  full_name text check (full_name is null or char_length(btrim(full_name)) between 2 and 100),
  country text check (country is null or char_length(btrim(country)) between 2 and 100),
  phone text check (phone is null or char_length(btrim(phone)) between 7 and 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists account_profiles_role_updated_idx
  on public.account_profiles (role, updated_at desc);

alter table public.account_profiles enable row level security;
revoke all on public.account_profiles from public, anon, authenticated;
grant all on public.account_profiles to service_role;

insert into public.account_profiles (user_id, role, full_name)
select
  account.id,
  role.role,
  case
    when char_length(btrim(coalesce(
      nullif(btrim(account.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(account.raw_user_meta_data ->> 'display_name'), '')
    ))) between 2 and 100 then btrim(coalesce(
      nullif(btrim(account.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(account.raw_user_meta_data ->> 'display_name'), '')
    ))
    else null
  end
from auth.users as account
join public.account_roles as role on role.user_id = account.id
where role.role in ('player', 'developer')
on conflict (user_id) do nothing;

create table if not exists public.account_auth_activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('player', 'developer')),
  event_type text not null check (event_type in ('signup', 'login')),
  occurred_at timestamptz not null default now(),
  ip_address inet,
  country text check (country is null or char_length(country) <= 20),
  region text check (region is null or char_length(region) <= 100),
  city text check (city is null or char_length(city) <= 100),
  browser_name text check (browser_name is null or char_length(browser_name) <= 100),
  browser_version text check (browser_version is null or char_length(browser_version) <= 32),
  operating_system text check (operating_system is null or char_length(operating_system) <= 100),
  device_type text check (device_type is null or char_length(device_type) <= 50),
  user_agent text check (user_agent is null or char_length(user_agent) <= 512),
  primary key (user_id, event_type)
);

create index if not exists account_auth_activity_role_event_idx
  on public.account_auth_activity (role, event_type, occurred_at desc);

alter table public.account_auth_activity enable row level security;
revoke all on public.account_auth_activity from public, anon, authenticated;
grant all on public.account_auth_activity to service_role;

-- Preserve the existing signup and last-authenticated timestamps for accounts
-- that predate request metadata collection. Their IP and browser fields remain
-- null until the next successful sign-in, rather than being guessed.
insert into public.account_auth_activity (user_id, role, event_type, occurred_at)
select account.id, role.role, 'signup', account.created_at
from auth.users as account
join public.account_roles as role on role.user_id = account.id
where role.role in ('player', 'developer')
on conflict (user_id, event_type) do nothing;

insert into public.account_auth_activity (user_id, role, event_type, occurred_at)
select account.id, role.role, 'login', account.last_sign_in_at
from auth.users as account
join public.account_roles as role on role.user_id = account.id
where role.role in ('player', 'developer')
  and account.last_sign_in_at is not null
on conflict (user_id, event_type) do nothing;
