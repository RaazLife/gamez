alter table public.game_submissions
  add column if not exists build_method text;

update public.game_submissions
set build_method = case
  when source_type = 'hosted' then 'hosted_url'
  else 'zip_upload'
end
where build_method is null;

alter table public.game_submissions
  alter column build_method set default 'hosted_url',
  alter column build_method set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'game_submissions_build_method_check'
      and conrelid = 'public.game_submissions'::regclass
  ) then
    alter table public.game_submissions
      add constraint game_submissions_build_method_check
      check (
        (source_type = 'hosted' and build_method = 'hosted_url')
        or (source_type = 'uploaded' and build_method in ('code_editor', 'zip_upload'))
      );
  end if;
end;
$$;

create table if not exists public.game_preview_shares (
  id uuid primary key default gen_random_uuid(),
  developer_user_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  object_path text not null unique,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  status text not null default 'pending_upload' check (status in ('pending_upload', 'ready')),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint game_preview_shares_ready_fields_check check (
    (status = 'pending_upload' and ready_at is null)
    or (status = 'ready' and ready_at is not null)
  )
);

create index if not exists game_preview_shares_owner_expiry_idx
  on public.game_preview_shares (developer_user_id, expires_at desc);

create table if not exists public.game_engagements (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.published_games (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  rating smallint check (rating is null or rating between 1 and 5),
  reaction text check (reaction is null or reaction in ('like', 'dislike')),
  feedback text check (feedback is null or char_length(btrim(feedback)) between 3 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (game_id, user_id),
  constraint game_engagements_nonempty_check check (rating is not null or reaction is not null or feedback is not null)
);

create index if not exists game_engagements_game_updated_idx
  on public.game_engagements (game_id, updated_at desc);

create index if not exists game_engagements_feedback_updated_idx
  on public.game_engagements (game_id, updated_at desc)
  where feedback is not null;

alter table public.game_preview_shares enable row level security;
alter table public.game_engagements enable row level security;
revoke all on public.game_preview_shares from public, anon, authenticated;
revoke all on public.game_engagements from public, anon, authenticated;
grant all on public.game_preview_shares to service_role;
grant all on public.game_engagements to service_role;

create or replace function public.get_public_game_engagement(p_game_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with eligible_game as (
    select game.id
    from public.published_games as game
    where game.id = p_game_id
      and game.is_published = true
      and game.archived_at is null
      and game.license_status = 'signed'
  ),
  totals as (
    select
      count(engagement.rating)::integer as rating_count,
      coalesce(round(avg(engagement.rating)::numeric, 1), 0) as average_rating,
      count(*) filter (where engagement.reaction = 'like')::integer as likes,
      count(*) filter (where engagement.reaction = 'dislike')::integer as dislikes,
      count(*) filter (where engagement.feedback is not null)::integer as feedback_count
    from eligible_game as game
    left join public.game_engagements as engagement on engagement.game_id = game.id
  ),
  recent_feedback as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object('text', recent.feedback, 'updatedAt', recent.updated_at)
        order by recent.updated_at desc
      ),
      '[]'::jsonb
    ) as items
    from (
      select engagement.feedback, engagement.updated_at
      from eligible_game as game
      join public.game_engagements as engagement on engagement.game_id = game.id
      where engagement.feedback is not null
      order by engagement.updated_at desc
      limit 12
    ) as recent
  )
  select case
    when exists (select 1 from eligible_game) then (
      select jsonb_build_object(
        'ratingCount', totals.rating_count,
        'averageRating', totals.average_rating,
        'likes', totals.likes,
        'dislikes', totals.dislikes,
        'feedbackCount', totals.feedback_count,
        'feedback', recent_feedback.items
      )
      from totals cross join recent_feedback
    )
    else null
  end;
$$;

create or replace function public.get_developer_game_engagement_summaries(p_developer_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'gameId', game.id,
        'ratingCount', totals.rating_count,
        'averageRating', totals.average_rating,
        'likes', totals.likes,
        'dislikes', totals.dislikes,
        'feedbackCount', totals.feedback_count,
        'feedback', totals.feedback
      )
      order by game.created_at desc
    ),
    '[]'::jsonb
  )
  from public.published_games as game
  cross join lateral (
    select
      count(engagement.rating)::integer as rating_count,
      coalesce(round(avg(engagement.rating)::numeric, 1), 0) as average_rating,
      count(*) filter (where engagement.reaction = 'like')::integer as likes,
      count(*) filter (where engagement.reaction = 'dislike')::integer as dislikes,
      count(*) filter (where engagement.feedback is not null)::integer as feedback_count
    from public.game_engagements as engagement
    where engagement.game_id = game.id
  ) as totals
  cross join lateral (
    select coalesce(
      jsonb_agg(
        jsonb_build_object('text', recent.feedback, 'updatedAt', recent.updated_at)
        order by recent.updated_at desc
      ),
      '[]'::jsonb
    ) as feedback
    from (
      select engagement.feedback, engagement.updated_at
      from public.game_engagements as engagement
      where engagement.game_id = game.id
        and engagement.feedback is not null
      order by engagement.updated_at desc
      limit 10
    ) as recent
  ) as feedback_rows
  where game.developer_user_id = p_developer_user_id;
$$;

revoke all on function public.get_public_game_engagement(uuid) from public;
revoke all on function public.get_developer_game_engagement_summaries(uuid) from public, anon, authenticated;
grant execute on function public.get_public_game_engagement(uuid) to anon, authenticated, service_role;
grant execute on function public.get_developer_game_engagement_summaries(uuid) to service_role;
