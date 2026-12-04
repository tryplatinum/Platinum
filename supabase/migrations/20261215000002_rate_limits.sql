-- Rate limits shared by every server instance.
--
-- Until now each server function counted requests in its own memory, which a
-- fresh instance forgets. This table holds one counter per key per window, and
-- take_rate_limit() adds one to it and says whether the caller is still under
-- the limit, in one statement, so two requests at the same moment can never
-- both take the last place.
--
-- Only the server's service role may call it. Members, students and anonymous
-- callers have no access to the table or the function. Keys are hashed by the
-- server before they arrive, so no address or user id is stored here.
--
-- Nothing existing changes. The server keeps its memory limit as a fallback
-- while this migration is not yet applied.

create table if not exists public.rate_limits (
  key text not null check (char_length(key) between 1 and 128),
  window_start timestamptz not null,
  hits integer not null default 0 check (hits >= 0),
  primary key (key, window_start)
);

comment on table public.rate_limits is 'Request counters for the server''s rate limits. Service role only. Keys are hashes.';

alter table public.rate_limits enable row level security;
-- No policy: with row level security on, nobody but the service role (which bypasses it) can read or write a row.
revoke all on table public.rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.rate_limits to service_role;

create index if not exists rate_limits_window_start on public.rate_limits (window_start);

-- Counts one request against `rate_key` in the current window of `window_seconds`,
-- and answers true while the count is at most `max_hits`. A refused request is
-- counted too, so a caller who keeps knocking stays refused for the window.
create or replace function public.take_rate_limit(rate_key text, max_hits integer, window_seconds integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  start timestamptz;
  taken integer;
begin
  if rate_key is null or char_length(rate_key) not between 1 and 128 then
    raise exception 'A rate limit needs a key of 1 to 128 characters.' using errcode = '22023';
  end if;
  if max_hits is null or max_hits < 1 or max_hits > 100000 then
    raise exception 'A rate limit allows between 1 and 100000 requests.' using errcode = '22023';
  end if;
  if window_seconds is null or window_seconds < 1 or window_seconds > 86400 then
    raise exception 'A rate limit window is between 1 second and 1 day.' using errcode = '22023';
  end if;

  start := to_timestamp(floor(extract(epoch from now()) / window_seconds) * window_seconds);

  -- One statement: the row is locked while it is counted, so concurrent calls each get their own number.
  insert into public.rate_limits as r (key, window_start, hits)
  values (rate_key, start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits into taken;

  -- Old windows are cleared now and then by the calls themselves.
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;

  return taken <= max_hits;
end;
$$;

revoke all on function public.take_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.take_rate_limit(text, integer, integer) to service_role;
