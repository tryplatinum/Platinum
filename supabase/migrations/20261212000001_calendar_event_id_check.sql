-- The check on meetings.google_event_id could never pass.
--
-- 20261207000001_calendar wrote it as a regular expression with the count
-- {1,1024}. Postgres allows a count of at most 255, and it only reads the
-- expression when a row with a value is written, so adding the column worked
-- and every later write of an event id failed with
-- "invalid regular expression: invalid repetition count(s)" (2201B). The event
-- was made in Google, its id was never saved, and the meeting kept saying it
-- was not on the calendar.
--
-- The same rule, written so it can be evaluated: only the characters Google
-- uses in an event id, and at most 1024 of them. No row is touched: no row
-- could hold a value.

alter table public.meetings drop constraint if exists meetings_google_event_id_check;
alter table public.meetings add constraint meetings_google_event_id_check
  check (google_event_id is null or (char_length(google_event_id) between 1 and 1024 and google_event_id ~ '^[A-Za-z0-9_-]+$'));
