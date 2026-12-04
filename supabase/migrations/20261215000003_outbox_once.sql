-- A reminder is never in flight twice.
--
-- A rule reminder carries a dedupe key ("<rule>:<task>:<recipient>"). Two
-- browsers queuing the same reminder in the same moment could each insert a
-- row. From here the database refuses the second while the first is queued or
-- being sent. A cancelled or failed row does not count, so Undo and a later
-- try still work, and neither does a sent one: the same reminder is meant to
-- go again after its repeat window (REPEAT_AFTER_DAYS in src/lib/reminders.ts),
-- and the browser already skips one sent inside that window.
--
-- Rows with no dedupe key are untouched.
--
-- The index is built inside the migration's transaction (not concurrently).
-- If two live rows already share a key, building it fails and the whole
-- migration fails with it: nothing is skipped and no row is changed.
-- queue_message is unchanged: its insert is what the index refuses, with
-- error code 23505 and this index's name, which the browser recognises.

create unique index outbox_dedupe_in_flight
  on public.outbox (firm_id, dedupe_key)
  where dedupe_key is not null and status in ('queued', 'sending');
