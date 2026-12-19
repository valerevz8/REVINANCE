-- Duplicate check: the clock time printed on a receipt / notification and a fingerprint of the scanned photo.
-- Both optional, never shown; the app compares them (with amount + date) to warn before the same transaction is saved twice.
alter table public.finance_transactions add column if not exists tx_time text check (tx_time is null or tx_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
alter table public.finance_transactions add column if not exists img_hash text check (img_hash is null or img_hash ~ '^[0-9a-f]{64}$');
