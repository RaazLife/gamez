alter table public.developer_profiles
  drop constraint if exists developer_profiles_status_check,
  drop constraint if exists developer_profiles_review_state_check;

alter table public.developer_profiles
  add constraint developer_profiles_status_check
    check (status in ('pending', 'reviewing', 'approved', 'rejected')),
  add constraint developer_profiles_review_state_check
    check (
      (status in ('pending', 'reviewing') and reviewed_at is null)
      or (status in ('approved', 'rejected') and reviewed_at is not null)
    );
