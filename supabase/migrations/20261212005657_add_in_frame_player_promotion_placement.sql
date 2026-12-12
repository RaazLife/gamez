alter table public.house_promotion_events
  drop constraint if exists house_promotion_events_placement_check;

alter table public.house_promotion_events
  add constraint house_promotion_events_placement_check check (placement in (
    'after-frame',
    'sidebar',
    'in-frame-level-end',
    'in-frame-pause',
    'in-frame-user-requested',
    'in-frame-player'
  ));

create or replace function public.record_house_promotion_event(
  p_event_id uuid,
  p_game_id uuid,
  p_placement text,
  p_event_type text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_rows bigint;
begin
  if p_event_id is null or p_game_id is null or p_placement is null or p_event_type is null
    or p_placement not in (
      'after-frame',
      'sidebar',
      'in-frame-level-end',
      'in-frame-pause',
      'in-frame-user-requested',
      'in-frame-player'
    )
    or p_event_type not in ('impression', 'click') then
    raise exception 'Invalid house-promotion event' using errcode = '22023';
  end if;

  insert into public.house_promotion_events (event_id, game_id, placement, event_type)
  select p_event_id, game.id, p_placement, p_event_type
  from public.published_games as game
  where game.id = p_game_id
    and game.is_published = true
    and game.archived_at is null
    and game.license_status = 'signed'
  on conflict (event_id) do nothing;

  get diagnostics inserted_rows = row_count;
  if inserted_rows = 1 then
    return true;
  end if;

  return exists (
    select 1
    from public.house_promotion_events as event
    where event.event_id = p_event_id
      and event.game_id = p_game_id
  );
end;
$$;

revoke all on function public.record_house_promotion_event(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_house_promotion_event(uuid, uuid, text, text) to service_role;
