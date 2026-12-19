-- Free plan: Ask Revi (op_type 'revi') at most 3 times per calendar month, inside the shared 10-credit pool.
-- Ask Revi runs on the pricier model with a long context, so it is the main AI cost driver for free users.
-- Pro / trial are unchanged. A refused question is not charged (nothing is reserved).
create or replace function public.rv_ai_reserve(p_uid uuid, p_op_id text, p_type text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_tier text; v_pro boolean; v_quota int; v_tz text; v_local timestamp; v_period text; v_reset timestamptz;
  v_used int; v_pend int; v_until timestamptz; v_since timestamptz; r public.finance_ai_usage%rowtype;
  v_extra int; v_pend_x int; v_from_extra boolean := false; v_revi int;
begin
  if p_type not in ('scan', 'split', 'voice', 'revi') then return jsonb_build_object('ok', false, 'error', 'bad_type'); end if;
  if p_op_id is null or length(p_op_id) < 8 or length(p_op_id) > 80 then return jsonb_build_object('ok', false, 'error', 'bad_op_id'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text, 7));
  v_tier := public.rv_ai_tier(p_uid);
  v_pro := v_tier <> 'free';
  v_quota := public.rv_ai_quota(p_uid, v_tier);
  v_tz := public.rv_user_tz(p_uid);
  v_local := now() at time zone v_tz;
  v_period := to_char(v_local, 'YYYY-MM');
  if v_tier = 'trial' then
    select trial_pro_until into v_until from public.finance_settings where user_id = p_uid;
    v_since := v_until - interval '30 days';
    v_reset := v_until;
  else
    v_since := null;
    v_reset := (date_trunc('month', v_local) + interval '1 month') at time zone v_tz;
  end if;

  select * into r from public.finance_ai_usage where user_id = p_uid and op_id = p_op_id;
  if found then
    if r.status = 'success' then
      if r.replays >= 2 or now() - r.completed_at > interval '10 minutes' then
        return jsonb_build_object('ok', false, 'error', 'duplicate_operation');
      end if;
      update public.finance_ai_usage set replays = replays + 1 where id = r.id;
      return jsonb_build_object('ok', true, 'replay', true, 'pro', v_pro, 'quota', v_quota, 'remaining', 0);
    elsif r.status = 'pending' and r.created_at > now() - interval '3 minutes' then
      return jsonb_build_object('ok', false, 'error', 'operation_in_progress');
    end if;
  end if;

  -- Free: Ask Revi capped per month (successful + in-flight questions this month).
  if p_type = 'revi' and not v_pro then
    select count(*) into v_revi from public.finance_ai_usage
      where user_id = p_uid and period = v_period and op_type = 'revi' and op_id <> p_op_id
        and (status = 'success' or (status = 'pending' and created_at > now() - interval '3 minutes'));
    if v_revi >= 3 then
      return jsonb_build_object('ok', false, 'error', 'revi_free_limit', 'pro', false, 'limit', 3, 'used', v_revi, 'resetAt', (date_trunc('month', v_local) + interval '1 month') at time zone v_tz);
    end if;
  end if;

  if v_since is not null then
    select count(*) filter (where status = 'success'),
           count(*) filter (where status = 'pending' and created_at > now() - interval '3 minutes' and op_id <> p_op_id)
      into v_used, v_pend from public.finance_ai_usage where user_id = p_uid and created_at >= v_since;
  else
    select count(*) filter (where status = 'success'),
           count(*) filter (where status = 'pending' and created_at > now() - interval '3 minutes' and op_id <> p_op_id)
      into v_used, v_pend from public.finance_ai_usage where user_id = p_uid and period = v_period;
  end if;

  if v_used + v_pend >= v_quota then
    v_extra := coalesce((select balance from public.ai_extra_credits where user_id = p_uid), 0);
    select count(*) into v_pend_x from public.finance_ai_usage
      where user_id = p_uid and status = 'pending' and from_extra and created_at > now() - interval '3 minutes' and op_id <> p_op_id;
    if v_extra - v_pend_x <= 0 then
      return jsonb_build_object('ok', false, 'error', 'quota_exceeded', 'pro', v_pro, 'quota', v_quota, 'used', v_used, 'resetAt', v_reset);
    end if;
    v_from_extra := true;
  end if;

  insert into public.finance_ai_usage (user_id, op_id, op_type, period, status, from_extra)
    values (p_uid, p_op_id, p_type, v_period, 'pending', v_from_extra)
  on conflict (user_id, op_id) do update
    set status = 'pending', op_type = excluded.op_type, period = excluded.period, created_at = now(), completed_at = null, from_extra = excluded.from_extra;
  return jsonb_build_object('ok', true, 'replay', false, 'pro', v_pro, 'quota', v_quota, 'remaining', greatest(v_quota - v_used - v_pend, 0), 'extra', v_from_extra);
end $function$;
