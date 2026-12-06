alter table public.event_sheets
  add column if not exists version integer not null default 1;