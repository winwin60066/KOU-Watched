create table if not exists public.watch_entries (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  type text not null check (type in ('movie', 'tv', 'anime')),
  media jsonb not null,
  status text not null check (status in ('watchlist', 'watching', 'completed', 'dropped')),
  season integer not null default 0 check (season >= 0),
  episode integer not null default 0 check (episode >= 0),
  minutes integer not null default 0 check (minutes >= 0),
  watched_date date,
  completed_date date,
  platform text not null default '',
  rating smallint not null default 0 check (rating between 0 and 5),
  saved_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- 已有数据库需要在这里把 type 约束升级为允许 anime。
alter table public.watch_entries drop constraint if exists watch_entries_type_check;
alter table public.watch_entries
  add constraint watch_entries_type_check check (type in ('movie', 'tv', 'anime'));

alter table public.watch_entries enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'watch_entries'
      and policyname = 'Users can read their own watch entries'
  ) then
    create policy "Users can read their own watch entries"
      on public.watch_entries
      for select
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'watch_entries'
      and policyname = 'Users can insert their own watch entries'
  ) then
    create policy "Users can insert their own watch entries"
      on public.watch_entries
      for insert
      to authenticated
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'watch_entries'
      and policyname = 'Users can update their own watch entries'
  ) then
    create policy "Users can update their own watch entries"
      on public.watch_entries
      for update
      to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'watch_entries'
      and policyname = 'Users can delete their own watch entries'
  ) then
    create policy "Users can delete their own watch entries"
      on public.watch_entries
      for delete
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;
end
$$;

grant select, insert, update, delete on public.watch_entries to authenticated;

create table if not exists public.watch_collections (
  user_id uuid not null references auth.users (id) on delete cascade,
  id uuid not null,
  title text not null check (char_length(title) between 1 and 60),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.watch_collections enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'watch_collections'
      and policyname = 'Users can manage their own watch collections'
  ) then
    create policy "Users can manage their own watch collections"
      on public.watch_collections
      for all
      to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;
end
$$;

grant select, insert, update, delete on public.watch_collections to authenticated;

create table if not exists public.watch_follows (
  user_id uuid not null references auth.users (id) on delete cascade,
  person_id text not null,
  person jsonb not null,
  roles text[] not null default '{}',
  known_credits jsonb not null default '[]'::jsonb check (jsonb_typeof(known_credits) = 'array'),
  baseline_initialized boolean not null default false,
  followed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, person_id)
);

create table if not exists public.watch_notifications (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  kind text not null check (kind in ('new_work', 'upcoming_work', 'premiere')),
  person jsonb,
  media jsonb not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  primary key (user_id, id)
);

create table if not exists public.watch_reservations (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  media jsonb not null,
  premiere_date date,
  reminded boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.watch_follows enable row level security;
alter table public.watch_notifications enable row level security;
alter table public.watch_reservations enable row level security;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['watch_follows', 'watch_notifications', 'watch_reservations']
  loop
    if not exists (
      select 1 from pg_policies p
      where schemaname = 'public'
        and p.tablename = table_name
        and p.policyname = 'Users can manage their own ' || table_name
    ) then
      execute format(
        'create policy %I on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
        'Users can manage their own ' || table_name,
        table_name
      );
    end if;
  end loop;
end
$$;

grant select, insert, update, delete on public.watch_follows to authenticated;
grant select, insert, update, delete on public.watch_notifications to authenticated;
grant select, insert, update, delete on public.watch_reservations to authenticated;
