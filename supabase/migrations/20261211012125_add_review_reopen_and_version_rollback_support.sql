alter table public.game_submissions
  add column if not exists rollback_target_version_number integer;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.game_submissions'::regclass
      and conname = 'game_submissions_rollback_target_check'
  ) then
    alter table public.game_submissions
      add constraint game_submissions_rollback_target_check
      check (
        rollback_target_version_number is null
        or (
          rollback_target_version_number >= 1
          and target_published_game_id is not null
        )
      );
  end if;
end;
$$;
