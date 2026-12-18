-- Weekly recap push (send-reminders, every Sunday at the user's chosen local time): on by default, the user can switch it off
-- or pick the time in Pengingat.
alter table public.finance_notification_prefs add column if not exists weekly_recap boolean not null default true;
alter table public.finance_notification_prefs add column if not exists recap_time time not null default '19:00';
