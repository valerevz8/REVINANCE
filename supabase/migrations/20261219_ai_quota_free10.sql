-- AI credits: Free 8 -> 10 per month. Pro and trial stay at 50. Per-user overrides (ai_quota_override) still win.
create or replace function public.rv_ai_quota(p_pro boolean) returns integer
language sql immutable as $$ select case when p_pro then 50 else 10 end $$;
create or replace function public.rv_ai_quota(p_uid uuid, p_tier text) returns integer
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select s.ai_quota_override from public.finance_settings s where s.user_id = p_uid),
                  case p_tier when 'paid' then 50 when 'trial' then 50 else 10 end)
$$;
