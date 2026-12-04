-- One daily AI allowance per firm, with a share per person, and a pending
-- assistant draft that can only ever be addressed to someone on the record.
--
-- 1. ai_usage and take_ai_budget(). Every model call the server makes for a
--    firm (drafts, translations, file sorting, the college list, the promise
--    check and the assistant) takes units from that firm's allowance for the
--    UTC day. Where a firm has more than one member, one person (or the
--    student link, or a Drive sync) may take only a share of it, so one cannot
--    use up the day for everyone. The assistant's own calls are still also
--    counted against its separate daily number (AGENT_DAILY_LIMIT), which keeps
--    the meaning it had in agent_usage. Only the service role may call it.
--    A refused call takes nothing. The server falls back to today's behaviour
--    while this migration is not applied.
--
-- 2. A trigger on agent_proposals. A pending draft's payload may name a parent
--    only by the id of a parent of that draft's own student, in the same firm,
--    and may never carry an address, a number or a chat id of its own: who a
--    message goes to always comes from the record when it is queued. The
--    student, firm and kind of a proposal never change after it is written.
--    Existing rows are not touched; the trigger checks new writes only.
--
-- Nothing existing changes meaning, and nothing is dropped.

-- ── 1. The allowance ────────────────────────────────────────────────────────

create table if not exists public.ai_usage (
  firm_id uuid not null references public.firms (id) on delete cascade,
  -- A member's user id, or 'student-link', 'drive' or 'server' for work no person started.
  who text not null check (char_length(who) between 1 and 64),
  day date not null,
  units integer not null default 0 check (units >= 0),
  assistant_calls integer not null default 0 check (assistant_calls >= 0),
  primary key (firm_id, day, who)
);

comment on table public.ai_usage is 'AI units each firm and person used per UTC day. Service role only.';

alter table public.ai_usage enable row level security;
-- No policy: with row level security on, only the service role (which bypasses it) reads or writes.
revoke all on table public.ai_usage from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_usage to service_role;

-- Takes `units` from today's allowance for `firm`, on behalf of `who`.
-- True when they were taken; false, taking nothing, when the firm's day, that
-- person's share of it, or (for the assistant) the assistant's own daily
-- number would be passed. One firm's calls take their turn on a lock, so two
-- calls at the same moment can never both take the last unit.
create or replace function public.take_ai_budget(
  firm uuid,
  who text,
  units integer,
  assistant boolean,
  firm_limit integer,
  share_percent integer,
  assistant_limit integer
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  today date := (now() at time zone 'utc')::date;
  firm_used integer;
  own_used integer;
  assistant_used integer;
  members integer;
  own_limit integer;
begin
  if firm is null or who is null or char_length(who) not between 1 and 64 then
    raise exception 'An AI allowance needs a firm and who is asking.' using errcode = '22023';
  end if;
  if units is null or units < 1 or units > 1000 then
    raise exception 'An AI call takes between 1 and 1000 units.' using errcode = '22023';
  end if;
  if firm_limit is null or firm_limit < 1 or firm_limit > 1000000 then
    raise exception 'A firm allowance is between 1 and 1000000 units.' using errcode = '22023';
  end if;
  if share_percent is null or share_percent < 1 or share_percent > 100 then
    raise exception 'A share is between 1 and 100 percent.' using errcode = '22023';
  end if;
  if assistant_limit is null or assistant_limit < 1 or assistant_limit > 1000000 then
    raise exception 'The assistant allowance is between 1 and 1000000 calls.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || firm::text || ':' || today::text, 0));

  select coalesce(sum(u.units), 0), coalesce(sum(u.assistant_calls), 0)
    into firm_used, assistant_used
    from public.ai_usage u
    where u.firm_id = firm and u.day = today;
  select coalesce(sum(u.units), 0)
    into own_used
    from public.ai_usage u
    where u.firm_id = firm and u.day = today and u.who = take_ai_budget.who;
  select count(*) into members from public.firm_members m where m.firm_id = firm;

  -- One person alone in a firm has the whole day. Otherwise each takes at most its share.
  own_limit := case when members <= 1 then firm_limit else greatest(1, ceil(firm_limit * share_percent / 100.0)::integer) end;

  if firm_used + units > firm_limit or own_used + units > own_limit then
    return false;
  end if;
  if assistant and assistant_used + 1 > assistant_limit then
    return false;
  end if;

  insert into public.ai_usage as u (firm_id, day, who, units, assistant_calls)
  values (take_ai_budget.firm, today, take_ai_budget.who, take_ai_budget.units, case when take_ai_budget.assistant then 1 else 0 end)
  on conflict (firm_id, day, who) do update
    set units = u.units + excluded.units,
        assistant_calls = u.assistant_calls + excluded.assistant_calls;

  -- Old days are cleared now and then by the calls themselves.
  if random() < 0.01 then
    delete from public.ai_usage where day < today - 35;
  end if;

  return true;
end;
$$;

revoke all on function public.take_ai_budget(uuid, text, integer, boolean, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.take_ai_budget(uuid, text, integer, boolean, integer, integer, integer) to service_role;

-- ── 2. A proposal names only people on the record ───────────────────────────

create or replace function public.agent_proposal_recipient_on_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  key text;
  parent_ref text;
begin
  if tg_op = 'UPDATE' then
    if new.firm_id is distinct from old.firm_id or new.student_id is distinct from old.student_id or new.kind is distinct from old.kind then
      raise exception 'A draft stays with the student it was written for.' using errcode = '42501';
    end if;
    if new.payload is not distinct from old.payload then
      return new;
    end if;
  end if;

  if new.payload is null or jsonb_typeof(new.payload) <> 'object' then
    return new;
  end if;

  -- Who a message goes to is looked up from the record when it is queued. A draft never carries an address of its own.
  foreach key in array array['email', 'phone', 'address', 'toAddress', 'toEmail', 'toPhone', 'lineId', 'line_id', 'wechatId', 'wechat_id', 'number'] loop
    if new.payload ? key then
      raise exception 'A draft cannot carry its own address. It goes to someone on the student''s record.' using errcode = '22023';
    end if;
  end loop;

  -- "to" says which kind of person (a template's "student" or "parent", or a profile value), never an address.
  if new.payload ? 'to' and coalesce(new.payload ->> 'to', '') ~ '@' and new.kind in ('message', 'parent_update', 'apply_template') then
    raise exception 'A draft cannot carry its own address. It goes to someone on the student''s record.' using errcode = '22023';
  end if;

  foreach key in array array['parentId', 'ownerParentId', 'patch.ownerParentId'] loop
    parent_ref := case when key = 'patch.ownerParentId' then new.payload -> 'patch' ->> 'ownerParentId' else new.payload ->> key end;
    if parent_ref is not null then
      if parent_ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or not exists (
          select 1 from public.parents p
          where p.id = parent_ref::uuid and p.student_id = new.student_id and p.firm_id = new.firm_id
        ) then
        raise exception 'A draft can only name a parent of its own student.' using errcode = '22023';
      end if;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.agent_proposal_recipient_on_record() from public, anon, authenticated;

drop trigger if exists agent_proposals_recipient_on_record on public.agent_proposals;
create trigger agent_proposals_recipient_on_record
  before insert or update on public.agent_proposals
  for each row execute function public.agent_proposal_recipient_on_record();
