-- "Catat dari notifikasi": an iPhone Shortcut (Back Tap -> screenshot -> text) sends what is on screen to the `capture` edge function
-- with the user's personal capture key. The text waits here until the user opens the app and confirms it as a transaction.
-- Keys are stored only as a SHA-256 hash; the plain key is shown once to the user when it is created.

create table if not exists public.finance_capture_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.finance_capture_tokens enable row level security;
revoke all on public.finance_capture_tokens from anon, authenticated; -- only the functions below and the edge function (service role)

create table if not exists public.finance_captures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  text text not null check (char_length(text) <= 4000),
  amount numeric,
  source text not null default 'shortcut'
);
create index if not exists finance_captures_user_time on public.finance_captures (user_id, created_at desc);
alter table public.finance_captures enable row level security;
create policy captures_select_own on public.finance_captures for select to authenticated using (user_id = auth.uid());
create policy captures_delete_own on public.finance_captures for delete to authenticated using (user_id = auth.uid());
revoke all on public.finance_captures from anon;
grant select, delete on public.finance_captures to authenticated;

-- New key for the signed-in user (replaces the old one). Returns the plain key once.
create or replace function public.rv_capture_new_key() returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  k := 'rvc_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.finance_capture_tokens (user_id, token_hash) values (auth.uid(), encode(sha256(convert_to(k, 'UTF8')), 'hex'))
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now(), last_used_at = null;
  return k;
end $$;
-- Whether the user has a key and when it was last used (never the key itself).
create or replace function public.rv_capture_key_status() returns json
language sql security definer set search_path = public stable as $$
  select json_build_object('has_key', count(*) > 0, 'created_at', max(created_at), 'last_used_at', max(last_used_at))
  from public.finance_capture_tokens where user_id = auth.uid();
$$;
create or replace function public.rv_capture_revoke_key() returns void
language sql security definer set search_path = public as $$
  delete from public.finance_capture_tokens where user_id = auth.uid();
$$;
revoke execute on function public.rv_capture_new_key(), public.rv_capture_key_status(), public.rv_capture_revoke_key() from public, anon;
grant execute on function public.rv_capture_new_key(), public.rv_capture_key_status(), public.rv_capture_revoke_key() to authenticated;
