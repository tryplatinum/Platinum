-- Student links: what a signed-in member may change about one.
--
-- A member makes, replaces and revokes a student's link from the browser. The
-- table's policies say only that the row is in the member's firm, so until now
-- a member could also bring a revoked link back, push an expiry into the
-- future, move a link to another student, or record someone else as its
-- maker. This trigger keeps a member's writes to what the screens do:
--
--   * created_by is the person signed in, whatever the row says;
--   * a new link expires within 30 days (the app's own window, plus an hour
--     for clocks that differ);
--   * a revoked link stays revoked and is not changed again;
--   * revoking stamps the time it happened;
--   * the expiry moves later only when the link is replaced (a new token in
--     the same write), and then within the same 30 days;
--   * the firm, the student and the maker of a link never change.
--
-- The server's own writes (no signed-in person) are not affected. Existing
-- rows are not read or changed: the trigger only judges new writes.

create or replace function public.student_link_guard()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  latest timestamptz := now() + interval '30 days' + interval '1 hour';
begin
  if caller is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.created_by := caller;
    if new.expires_at is null or new.expires_at > latest then
      raise exception 'A student link lasts 30 days at most.' using errcode = '22023';
    end if;
    if new.revoked_at is not null then
      new.revoked_at := now();
    end if;
    return new;
  end if;

  if new.firm_id is distinct from old.firm_id
    or new.student_id is distinct from old.student_id
    or new.created_by is distinct from old.created_by then
    raise exception 'A student link stays with its student.' using errcode = '42501';
  end if;

  if old.revoked_at is not null then
    if new.revoked_at is distinct from old.revoked_at
      or new.token_hash is distinct from old.token_hash
      or new.expires_at is distinct from old.expires_at then
      raise exception 'This link was turned off. Make a new one.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.revoked_at is not null then
    new.revoked_at := now();
  end if;

  if new.expires_at > old.expires_at
    and (new.token_hash is not distinct from old.token_hash or new.expires_at > latest) then
    raise exception 'A student link lasts 30 days at most.' using errcode = '22023';
  end if;

  return new;
end
$$;

revoke execute on function public.student_link_guard() from public, anon, authenticated;

create trigger student_links_guard
  before insert or update on public.student_links
  for each row execute function public.student_link_guard();
