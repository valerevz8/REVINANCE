-- Revi Snap: the AI reads a capture right away; its result (the parse-transaction response) is kept here so the app can confirm it
-- without reading (and charging) again. Null = not read yet (no credits / AI error): the app reads it when processing.
alter table public.finance_captures add column if not exists items jsonb;
