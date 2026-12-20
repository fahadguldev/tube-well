-- Tube-Well Hisaab: cloud backup schema for Supabase.
-- Run this once in Supabase → SQL Editor → New query → Run.
-- Each row belongs to the signed-in owner (owner_id), protected by Row Level Security.

create or replace function public.tw_touch() returns trigger language plpgsql as $$
begin
  -- Never let an older copy (e.g. from a phone that was offline) replace a newer one.
  -- Keep the newer row and give it a fresh server time, so the older phone downloads it.
  if tg_op = 'UPDATE' and new.updated_at_ms < old.updated_at_ms then
    new := old;
  end if;
  new.server_updated_at := clock_timestamp();
  if new.owner_id is null then new.owner_id := auth.uid(); end if;
  return new;
end $$;

create table if not exists public.customers (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  phone text not null default '',
  last_active_at bigint not null default 0,
  created_at_ms bigint not null,
  updated_at_ms bigint not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.rates (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  rate numeric not null,
  from_at bigint not null,
  created_at_ms bigint not null,
  updated_at_ms bigint not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.sessions (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  customer_id uuid not null,
  start_at bigint not null,
  end_at bigint,
  running boolean not null default false,
  rate numeric not null,
  minutes integer not null default 0,
  amount numeric not null default 0,
  note text not null default '',
  edited boolean not null default false,
  created_at_ms bigint not null,
  updated_at_ms bigint not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.payments (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  customer_id uuid not null,
  amount numeric not null,
  date bigint not null,
  note text not null default '',
  edited boolean not null default false,
  created_at_ms bigint not null,
  updated_at_ms bigint not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp()
);

do $$
declare t text;
begin
  foreach t in array array['customers','rates','sessions','payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all using (owner_id = auth.uid()) with check (owner_id = auth.uid())', t);
    execute format('drop trigger if exists tw_touch on public.%I', t);
    execute format('create trigger tw_touch before insert or update on public.%I for each row execute function public.tw_touch()', t);
    execute format('create index if not exists %I on public.%I (owner_id, server_updated_at)', t || '_sync_idx', t);
  end loop;
end $$;
