create extension if not exists "pgcrypto";

do $$
begin
  if not exists (
    select 1
    from pg_type
    where typname = 'shift_status'
  ) then
    create type public.shift_status as enum (
      'unassigned',
      'pending',
      'confirmed',
      'at_risk'
    );
  end if;
end $$;

create table if not exists public.sites (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  address text,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.guards (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone_number text not null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (operator_id, phone_number)
);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references auth.users(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  start_time timestamptz not null,
  end_time timestamptz not null,
  assigned_guard_id uuid references public.guards(id) on delete set null,
  status public.shift_status not null default 'unassigned',
  assignment_sent_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  check (end_time > start_time)
);

create index if not exists idx_sites_operator_id on public.sites(operator_id);
create index if not exists idx_guards_operator_id on public.guards(operator_id);
create index if not exists idx_shifts_operator_id on public.shifts(operator_id);
create index if not exists idx_shifts_status on public.shifts(status);

alter table public.sites enable row level security;
alter table public.guards enable row level security;
alter table public.shifts enable row level security;

drop policy if exists "sites_select_own" on public.sites;
create policy "sites_select_own"
  on public.sites
  for select
  to authenticated
  using (auth.uid() = operator_id);

drop policy if exists "sites_insert_own" on public.sites;
create policy "sites_insert_own"
  on public.sites
  for insert
  to authenticated
  with check (auth.uid() = operator_id);

drop policy if exists "sites_update_own" on public.sites;
create policy "sites_update_own"
  on public.sites
  for update
  to authenticated
  using (auth.uid() = operator_id)
  with check (auth.uid() = operator_id);

drop policy if exists "guards_select_own" on public.guards;
create policy "guards_select_own"
  on public.guards
  for select
  to authenticated
  using (auth.uid() = operator_id);

drop policy if exists "guards_insert_own" on public.guards;
create policy "guards_insert_own"
  on public.guards
  for insert
  to authenticated
  with check (auth.uid() = operator_id);

drop policy if exists "guards_update_own" on public.guards;
create policy "guards_update_own"
  on public.guards
  for update
  to authenticated
  using (auth.uid() = operator_id)
  with check (auth.uid() = operator_id);

drop policy if exists "shifts_select_own" on public.shifts;
create policy "shifts_select_own"
  on public.shifts
  for select
  to authenticated
  using (auth.uid() = operator_id);

drop policy if exists "shifts_insert_own" on public.shifts;
create policy "shifts_insert_own"
  on public.shifts
  for insert
  to authenticated
  with check (auth.uid() = operator_id);

drop policy if exists "shifts_update_own" on public.shifts;
create policy "shifts_update_own"
  on public.shifts
  for update
  to authenticated
  using (auth.uid() = operator_id)
  with check (auth.uid() = operator_id);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'sites'
  ) then
    alter publication supabase_realtime add table public.sites;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'guards'
  ) then
    alter publication supabase_realtime add table public.guards;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'shifts'
  ) then
    alter publication supabase_realtime add table public.shifts;
  end if;
end $$;
