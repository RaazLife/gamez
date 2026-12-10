alter table public.developer_game_drafts
  drop constraint if exists developer_game_drafts_build_object_path_check;

alter table public.developer_game_drafts
  add constraint developer_game_drafts_build_object_path_check
  check (build_object_path is null or build_object_path ~ '^incoming/[0-9a-f-]{36}[.]zip$');
