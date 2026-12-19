-- Short split bill links (app.revinance.app/s/<id>): a long #split=<code> link got cut by WhatsApp and opened the app instead.
-- The app saves the same code under a random 8-character id; anyone with the id can read it (like the old link), nobody can list them.
create table if not exists public.split_links (
  id text primary key check (id ~ '^[A-Za-z0-9]{8}$'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null check (length(code) between 10 and 30000 and code ~ '^[A-Za-z0-9_-]+$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '180 days'
);
alter table public.split_links enable row level security;
drop policy if exists split_links_insert_own on public.split_links;
create policy split_links_insert_own on public.split_links for insert to authenticated with check (user_id = auth.uid());
revoke all on public.split_links from anon, authenticated;
grant insert (id, code) on public.split_links to authenticated;

create or replace function public.rv_split_get(p_id text) returns text
language sql stable security definer set search_path = public as $$
  select code from public.split_links where id = p_id and expires_at > now()
$$;
revoke all on function public.rv_split_get(text) from public;
grant execute on function public.rv_split_get(text) to anon, authenticated;

-- daily cleanup of expired links
select cron.schedule('rv-split-links-cleanup', '35 18 * * *', $$delete from public.split_links where expires_at < now()$$);
