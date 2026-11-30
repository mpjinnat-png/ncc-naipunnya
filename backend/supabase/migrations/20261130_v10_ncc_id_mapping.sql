-- Preserve V10's separate display NCC ID while keeping the full Regimental Number
-- as the canonical cadet key used by authentication and related records.

begin;

alter table public.cadets
  add column if not exists ncc_id text;

create unique index if not exists cadets_ncc_id_unique
  on public.cadets (ncc_id)
  where ncc_id is not null;

commit;
