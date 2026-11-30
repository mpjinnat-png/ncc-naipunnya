-- Naipunnya NCC V10 compatibility migration
-- Adds fields and parade records required by the existing V10 dashboard.
-- Apply only to the new Supabase project after reviewing this migration.

begin;

-- V10 cadet profile fields that are not present in the original core schema.
alter table public.cadets
  add column if not exists gender text,
  add column if not exists guardian_name text,
  add column if not exists guardian_phone text,
  add column if not exists emergency_name text,
  add column if not exists emergency_phone text,
  add column if not exists profile_data jsonb not null default '{}'::jsonb,
  add column if not exists pending_profile jsonb,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles(id) on delete set null;

-- V10 QR attendance is tied to a parade session and a one-time session token.
create table if not exists public.parades (
  id text primary key,
  parade_date date not null,
  parade_number smallint not null check (parade_number between 1 and 36),
  token text not null unique,
  sections jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  is_finalized boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check (not (is_active and is_finalized))
);

create index if not exists parades_date_idx
  on public.parades(parade_date desc);
create index if not exists parades_active_idx
  on public.parades(is_active, parade_date desc);

-- Extend attendance to retain the V10 parade/session metadata.
alter table public.attendance
  add column if not exists parade_id text references public.parades(id) on update cascade on delete set null,
  add column if not exists section text,
  add column if not exists method text not null default 'Manual',
  add column if not exists session_type text;

-- Preserve existing rows while allowing V10's Leave status.
alter table public.attendance
  drop constraint if exists attendance_status_check;
alter table public.attendance
  add constraint attendance_status_check
  check (status in ('Present','Absent','Camp','Leave'));

create index if not exists attendance_parade_idx
  on public.attendance(parade_id, cadet_id);

alter table public.parades enable row level security;

drop policy if exists parades_read_ano_or_active_cadet on public.parades;
create policy parades_read_ano_or_active_cadet on public.parades
for select to authenticated
using (
  public.is_ano()
  or (
    is_active = true
    and is_finalized = false
    and exists (
      select 1
      from public.cadets c
      where c.id = public.current_cadet_id()
        and c.enrol_status = 'Verified'
        and c.account_status = 'Active'
    )
    and not public.cadet_first_login_pending()
  )
);

drop policy if exists parades_ano_manage on public.parades;
create policy parades_ano_manage on public.parades
for all to authenticated
using (public.is_ano())
with check (public.is_ano());

revoke all on public.parades from anon;
grant select, insert, update, delete on public.parades to authenticated;

commit;

-- Verify after applying:
-- select column_name, data_type
-- from information_schema.columns
-- where table_schema = 'public' and table_name in ('cadets','attendance','parades')
-- order by table_name, ordinal_position;
