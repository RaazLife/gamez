alter table public.account_profiles
  add column if not exists gender text;

alter table public.account_profiles
  drop constraint if exists account_profiles_gender_check;

alter table public.account_profiles
  add constraint account_profiles_gender_check check (
    gender is null
    or gender in ('woman', 'man', 'non_binary', 'another_identity', 'prefer_not_to_say')
  );

comment on column public.account_profiles.gender is
  'Optional private account gender selection; never include this field in public profile or leaderboard responses.';
