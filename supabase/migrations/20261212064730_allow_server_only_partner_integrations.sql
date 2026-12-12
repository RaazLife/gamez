alter table public.developer_api_integrations
  alter column allowed_origins set default '{}'::text[];

alter table public.developer_api_integrations
  drop constraint if exists developer_api_integrations_allowed_origins_check;

alter table public.developer_api_integrations
  add constraint developer_api_integrations_allowed_origins_check
  check (cardinality(allowed_origins) between 0 and 10);
