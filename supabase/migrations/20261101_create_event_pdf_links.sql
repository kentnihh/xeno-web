create table if not exists public.event_pdf_links (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  token text not null unique,
  sheet_names text[] not null default '{}',
  include_family_data boolean not null default false,
  orientation text not null default 'portrait' check (orientation in ('portrait','landscape')),
  expires_at timestamptz not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_event_pdf_links_event_id on public.event_pdf_links(event_id);
create index if not exists idx_event_pdf_links_expires_at on public.event_pdf_links(expires_at);

-- RLS aktif tanpa policy: hanya service role (server) yang bisa baca/tulis.
alter table public.event_pdf_links enable row level security;