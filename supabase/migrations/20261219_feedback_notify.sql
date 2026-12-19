-- Every new in-app review / feature request is emailed to support@revinance.app by the feedback-notify edge function.
-- Fire-and-forget through pg_net (the insert never waits on, or fails because of, the email).
create or replace function public.rv_feedback_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://pyowgrssllabamqnkleo.supabase.co/functions/v1/feedback-notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from public.finance_push_config where id = 1)),
    body := jsonb_build_object('id', new.id),
    timeout_milliseconds := 15000);
  return new;
exception when others then
  return new; -- never block saving feedback
end $$;
revoke all on function public.rv_feedback_notify() from public, anon, authenticated;
drop trigger if exists rv_feedback_notify on public.finance_feedback;
create trigger rv_feedback_notify after insert on public.finance_feedback for each row execute function public.rv_feedback_notify();
