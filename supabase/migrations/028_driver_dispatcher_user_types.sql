-- 028a: add driver/dispatcher to user_type.
-- Run this file ALONE first and let it finish. Postgres cannot use a new enum value
-- in the same transaction that adds it, so 028b must be run as a separate query.

alter type public.user_type add value if not exists 'driver';
alter type public.user_type add value if not exists 'dispatcher';
