-- Client error log (crashes / uncaught errors from the app). Users can only INSERT their own rows; nobody can read them
-- through the API (no SELECT policy): the owner reads them in the Supabase dashboard / SQL.
create table if not exists public.finance_client_errors (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null,
  message text not null,
  stack text,
  url text,
  app_version text,
  user_agent text
);
create index if not exists finance_client_errors_user_time on public.finance_client_errors (user_id, created_at desc);
alter table public.finance_client_errors enable row level security;
create policy client_errors_insert_own on public.finance_client_errors
  for insert to authenticated with check (user_id = auth.uid());
revoke all on public.finance_client_errors from anon;
grant insert on public.finance_client_errors to authenticated;
revoke select, update, delete on public.finance_client_errors from authenticated;

-- Abuse guard + trimming: at most 100 rows per user per day, long text cut server-side too.
create or replace function public.rv_client_error_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.finance_client_errors where user_id = NEW.user_id and created_at > now() - interval '1 day') >= 100 then
    return null; -- silently dropped
  end if;
  NEW.kind := left(NEW.kind, 30); NEW.message := left(NEW.message, 500); NEW.stack := left(NEW.stack, 4000);
  NEW.url := left(NEW.url, 300); NEW.app_version := left(NEW.app_version, 20); NEW.user_agent := left(NEW.user_agent, 300);
  NEW.created_at := now();
  return NEW;
end $$;
revoke execute on function public.rv_client_error_guard() from public, anon, authenticated;
create trigger trg_rv_client_error_guard before insert on public.finance_client_errors
  for each row execute function public.rv_client_error_guard();

-- Keep 60 days.
select cron.schedule('rv-client-errors-cleanup', '20 18 * * *', $$delete from public.finance_client_errors where created_at < now() - interval '60 days'$$);
