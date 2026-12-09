alter table public.published_games
  add column if not exists source_submission_id uuid
    references public.game_submissions(id) on delete restrict,
  add column if not exists agreement_reference text,
  add column if not exists agreement_signed_at date,
  add column if not exists hosting_verified_at timestamptz,
  add column if not exists hosting_verified_by text,
  add column if not exists hosting_notes text;

create unique index if not exists published_games_source_submission_uidx
  on public.published_games (source_submission_id)
  where source_submission_id is not null;

alter table public.published_games
  add constraint published_games_release_evidence_check
  check (
    (
      source_submission_id is null
      and agreement_reference is null
      and agreement_signed_at is null
      and hosting_verified_at is null
      and hosting_verified_by is null
      and hosting_notes is null
    )
    or
    (
      source_submission_id is not null
      and agreement_reference is not null
      and char_length(btrim(agreement_reference)) between 3 and 120
      and agreement_signed_at is not null
      and hosting_verified_at is not null
      and hosting_verified_by is not null
      and char_length(btrim(hosting_verified_by)) between 3 and 254
      and hosting_notes is not null
      and char_length(btrim(hosting_notes)) between 20 and 1000
    )
  );

alter table public.published_games
  add constraint published_games_public_release_check
  check (
    not is_published
    or (
      license_status = 'signed'
      and source_submission_id is not null
      and agreement_reference is not null
      and agreement_signed_at is not null
      and hosting_verified_at is not null
      and hosting_verified_by is not null
      and hosting_notes is not null
    )
  );

-- Keep the agreement and review evidence private: RLS filters rows, not columns.
revoke select on public.published_games from anon, authenticated;
grant select (
  slug,
  title,
  genre,
  kicker,
  description,
  long_description,
  source_type,
  launch_url,
  developer_name,
  developer_url,
  cover_url,
  accent,
  badge,
  play_time,
  controls,
  difficulty,
  emoji,
  license_status,
  is_published,
  created_at,
  updated_at
) on public.published_games to anon, authenticated;
