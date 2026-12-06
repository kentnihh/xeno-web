-- Sisakan link terbaru per event, hapus sisanya
delete from public.event_pdf_links a
using public.event_pdf_links b
where a.event_id = b.event_id
  and (a.created_at < b.created_at
       or (a.created_at = b.created_at and a.id < b.id));

alter table public.event_pdf_links
  add constraint event_pdf_links_event_id_unique unique (event_id);