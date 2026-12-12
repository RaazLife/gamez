alter table public.affiliate_profiles
  alter column status set default 'pending',
  drop constraint if exists affiliate_profiles_status_check;

alter table public.affiliate_profiles
  add column if not exists contact_email text,
  add column if not exists organization_name text,
  add column if not exists website_url text,
  add column if not exists intended_use text,
  add column if not exists reviewer_notes text,
  add column if not exists reviewed_by uuid references auth.users (id) on delete set null,
  add column if not exists reviewed_at timestamptz;

-- Previously registered affiliates must be reviewed under the new approval gate.
update public.affiliate_profiles
set status = 'pending',
    reviewer_notes = null,
    reviewed_by = null,
    reviewed_at = null,
    updated_at = pg_catalog.clock_timestamp()
where status = 'active';

alter table public.affiliate_profiles
  add constraint affiliate_profiles_status_check
  check (status in ('pending', 'reviewing', 'active', 'rejected', 'suspended'));

comment on column public.affiliate_profiles.status is
  'Affiliate access is denied until an allowlisted admin explicitly approves the application and sets status to active.';
comment on column public.affiliate_profiles.website_url is
  'Applicant-provided public platform, publisher, or creator URL; visible only to service-role admin review.';
comment on column public.affiliate_profiles.intended_use is
  'Applicant-provided explanation of intended affiliate catalog and embed use; visible only to service-role admin review.';

alter table public.affiliate_game_permissions
  add column if not exists revoked_by_user_id uuid references auth.users (id) on delete set null;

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
    join public.developer_profiles as developer on developer.user_id = game.developer_user_id
    where game.id = new.game_id
      and game.developer_user_id = new.developer_user_id
      and game.is_published = true
      and game.archived_at is null
      and game.license_status = 'signed'
      and developer.status = 'approved'
  ) then
    raise exception 'Affiliate permission must match a live game owned by an approved developer' using errcode = '23503';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_affiliate_game_permission_owner() from public, anon, authenticated;
grant execute on function public.enforce_affiliate_game_permission_owner() to service_role;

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
        revoked_by_user_id = coalesce(permission.revoked_by_user_id, old.developer_user_id),
        updated_at = pg_catalog.clock_timestamp()
    where permission.game_id = new.id
      and permission.revoked_at is null;
  end if;

  return new;
end;
$$;

revoke all on function public.revoke_affiliate_permissions_after_owner_change() from public, anon, authenticated;
grant execute on function public.revoke_affiliate_permissions_after_owner_change() to service_role;

create or replace function public.revoke_affiliate_permissions_after_developer_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'approved' and new.status is distinct from 'approved' then
    update public.affiliate_game_permissions as permission
    set revoked_at = coalesce(permission.revoked_at, pg_catalog.clock_timestamp()),
        updated_at = pg_catalog.clock_timestamp()
    where permission.developer_user_id = old.user_id
      and permission.revoked_at is null;
  end if;

  return new;
end;
$$;

revoke all on function public.revoke_affiliate_permissions_after_developer_status_change() from public, anon, authenticated;
grant execute on function public.revoke_affiliate_permissions_after_developer_status_change() to service_role;

drop trigger if exists revoke_affiliate_permissions_after_developer_status_change on public.developer_profiles;
create trigger revoke_affiliate_permissions_after_developer_status_change
  after update of status on public.developer_profiles
  for each row
  when (old.status = 'approved' and new.status is distinct from 'approved')
  execute function public.revoke_affiliate_permissions_after_developer_status_change();

create or replace function public.revoke_affiliate_permission_after_game_unpublish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_published is distinct from true or new.archived_at is not null or new.license_status is distinct from 'signed' then
    update public.affiliate_game_permissions as permission
    set revoked_at = coalesce(permission.revoked_at, pg_catalog.clock_timestamp()),
        updated_at = pg_catalog.clock_timestamp()
    where permission.game_id = new.id
      and permission.revoked_at is null;
  end if;

  return new;
end;
$$;

revoke all on function public.revoke_affiliate_permission_after_game_unpublish() from public, anon, authenticated;
grant execute on function public.revoke_affiliate_permission_after_game_unpublish() to service_role;

drop trigger if exists revoke_affiliate_permission_after_game_unpublish on public.published_games;
create trigger revoke_affiliate_permission_after_game_unpublish
  after update of is_published, archived_at, license_status on public.published_games
  for each row
  when (
    old.is_published is distinct from new.is_published
    or old.archived_at is distinct from new.archived_at
    or old.license_status is distinct from new.license_status
  )
  execute function public.revoke_affiliate_permission_after_game_unpublish();
