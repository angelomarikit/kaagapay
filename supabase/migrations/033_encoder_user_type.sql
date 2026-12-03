-- 033: add the encoder role to user_type.
-- Run this file ALONE first and let it finish. Postgres cannot use a new enum value
-- in the same transaction that adds it, so 034 must be run as a separate query.

alter type public.user_type add value if not exists 'encoder';
