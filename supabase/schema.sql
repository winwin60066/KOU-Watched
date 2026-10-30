create table if not exists public.watch_entries (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  type text not null check (type in ('movie', 'tv')),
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
