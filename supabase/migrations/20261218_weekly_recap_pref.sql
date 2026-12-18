-- Weekly recap push (send-reminders, Sunday 19:00 local): on by default, the user can switch it off in Pengingat.
alter table public.finance_notification_prefs add column if not exists weekly_recap boolean not null default true;
