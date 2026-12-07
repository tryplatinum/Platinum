-- Meeting history and promises: the data (docs/meetings/PLAN.md section 1).
-- Add only.
--
--   meeting_promises      one tracked promise from "what was agreed" in a
--                         meeting: who (student, parent, counselor or someone
--                         else), what, by when, open, done or dropped (with an
--                         optional reason), the task that carries it out (a
--                         task of the same student) and how that link was made
--                         (auto, confirmed, manual). Overdue is not stored: it
--                         is open with its date before today. A linked
--                         promise's stored status stays open; what a screen
--                         shows follows its task. Members of the firm read
--                         it; every write goes through the functions below or
--                         the server. A student reads nothing here.
--   tasks, meetings       a unique (firm_id, student_id, id), so a promise's
--                         meeting and task are tied to its own student.
--   meeting_promises_written_  a trigger: a promise never moves to another
--                         firm, student, meeting or transcript (it only
--                         loses its transcript when that is deleted), never
--                         changes who made it; updated_at and done_at are kept here;
--                         a promise whose task goes (deleted) is left open and
--                         unlinked.
--   meeting_promise_is_decision_()  whether one agreement is a decision
--                         (made done) or a to-do (made open). The same rule as
--                         isDecision in shared/meetingPromises.ts.
--   meeting_promises_from_transcript_()  makes a ready transcript's promises
--                         from its agreements: untouched promises of the
--                         meeting are replaced, the ones a counselor handled
--                         are kept.
--   save_transcript_drafts()  replaced, same six arguments, same body, plus
--                         the meeting's promises made from the agreements it
--                         saves.
--   meeting_transcripts_deleting_()  a trigger: deleting a transcript deletes
--                         its untouched promises; the ones a counselor handled
--                         stay, with no transcript.
--   meeting_line_(), meeting_promise_quote_()  the Activity line a claim or a
--                         promise change writes (who, the student, at most
--                         the promise's first 60 characters).
--   claim_meeting()       a member makes a meeting with no counselor theirs.
--   set_promise_status(), link_promise(), unlink_promise()  a member's only
--                         writes to a promise.
--   backfill              promises from every ready transcript's agreements.
--
-- Promises are counselors' records: never on the student page, /me, the
-- student link or in a family message unless a counselor writes it there
-- through approval. Deletion: a promise goes with its firm, student or
-- meeting; a deleted transcript takes only its untouched promises (the
-- others stay, with no transcript); a deleted task leaves its promise open
-- and unlinked; a deleted parent leaves the promise without that parent.
--
-- Named one after the latest version in either list on Dec 6, 2026: remote
-- (`npx supabase migration list --remote`, project Platinum) and local files
-- both end at 20261215000024.
--
-- Not pushed.

-- ── Keys on tasks and meetings ─────────────────────────────────────────────

alter table public.tasks add constraint tasks_firm_student_id_key unique (firm_id, student_id, id);
alter table public.meetings add constraint meetings_firm_student_id_key unique (firm_id, student_id, id);

-- ── meeting_promises ───────────────────────────────────────────────────────

create table public.meeting_promises (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  meeting_id uuid not null,
  -- The transcript and the item of its agreements this came from. The index
  -- is emptied when a newer drafting run no longer owns it.
  transcript_id uuid,
  agreement_index integer check (agreement_index between 0 and 39),
  who text not null check (who in ('student', 'parent', 'counselor', 'other')),
  -- One of this student's parents, when the name said matches one of them.
  parent_id uuid,
  name text check (char_length(name) <= 200),
  what text not null check (char_length(btrim(what)) between 1 and 300),
  due date,
  status text not null default 'open' check (status in ('open', 'done', 'dropped')),
  dropped_reason text check (char_length(dropped_reason) <= 200),
  task_id uuid,
  link_kind text check (link_kind in ('auto', 'confirmed', 'manual')),
  at_seconds integer check (at_seconds between 0 and 14400),
  -- When a counselor last changed it by hand (status, link, unlink). An
  -- automatic link does not count. Untouched promises are the ones a newer
  -- drafting run replaces.
  touched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  unique (firm_id, id),
  check (agreement_index is null or transcript_id is not null),
  check (parent_id is null or who = 'parent'),
  check (dropped_reason is null or status = 'dropped'),
  check ((task_id is null) = (link_kind is null)),
  check (status <> 'dropped' or task_id is null),
  check ((status = 'done') = (done_at is not null)),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, student_id, meeting_id) references public.meetings (firm_id, student_id, id) on delete cascade,
  -- A deleted transcript: its untouched promises go with it (the trigger
  -- meeting_transcripts_deleting below); the ones a counselor handled stay,
  -- with no transcript and no place in its agreements.
  foreign key (firm_id, transcript_id) references public.meeting_transcripts (firm_id, id) on delete set null (transcript_id),
  foreign key (firm_id, student_id, parent_id) references public.parents (firm_id, student_id, id) on delete set null (parent_id),
  foreign key (firm_id, student_id, task_id) references public.tasks (firm_id, student_id, id) on delete set null (task_id)
);

-- One promise per item of a transcript's agreements.
create unique index meeting_promises_one_per_agreement on public.meeting_promises (transcript_id, agreement_index)
  where transcript_id is not null and agreement_index is not null;
create index meeting_promises_student_idx on public.meeting_promises (firm_id, student_id);
create index meeting_promises_meeting_idx on public.meeting_promises (firm_id, meeting_id);
create index meeting_promises_task_idx on public.meeting_promises (firm_id, task_id) where task_id is not null;
create index meeting_promises_due_idx on public.meeting_promises (firm_id, due) where status = 'open';

-- A promise stays with its firm, student, meeting, transcript and maker; its
-- transcript is of the same meeting. updated_at and done_at are kept here.
-- When its task goes (the foreign key empties task_id), the link goes too, so
-- the promise is left open and unlinked.
create function public.meeting_promises_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.firm_id is distinct from old.firm_id or new.student_id is distinct from old.student_id
       or new.meeting_id is distinct from old.meeting_id
       or (new.transcript_id is distinct from old.transcript_id and new.transcript_id is not null)
       or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
      raise exception 'A promise stays with its meeting, transcript and maker.' using errcode = '42501';
    end if;
    if new.agreement_index is distinct from old.agreement_index and new.agreement_index is not null and old.agreement_index is not null then
      raise exception 'A promise keeps its place in what was agreed.' using errcode = '42501';
    end if;
    -- Its transcript deleted: the promise stays, with no place in its agreements.
    if new.transcript_id is null and old.transcript_id is not null then
      new.agreement_index := null;
    end if;
  end if;
  if new.transcript_id is not null and (tg_op = 'INSERT' or new.agreement_index is distinct from old.agreement_index) and not exists (
    select 1 from public.meeting_transcripts t where t.id = new.transcript_id and t.firm_id = new.firm_id and t.meeting_id = new.meeting_id
  ) then
    raise exception 'A promise comes from a transcript of its own meeting.' using errcode = '23514';
  end if;
  if new.task_id is null then
    new.link_kind := null;
  end if;
  if new.status = 'done' then
    new.done_at := case when tg_op = 'UPDATE' and old.status = 'done' then old.done_at else coalesce(new.done_at, now()) end;
  else
    new.done_at := null;
  end if;
  new.updated_at := now();
  return new;
end
$$;

revoke all on function public.meeting_promises_written_() from public, anon, authenticated;

create trigger meeting_promises_written before insert or update on public.meeting_promises
  for each row execute function public.meeting_promises_written_();

-- Deleting a transcript deletes only its untouched promises: never one a
-- counselor changed by hand (its status, a link they made or confirmed, an
-- unlink; touched_at is set). Those stay, and the foreign key empties their
-- transcript_id (the trigger above empties agreement_index with it). An
-- automatic link is not a touch, so an untouched promise linked automatically
-- goes too; its task stays.
create function public.meeting_transcripts_deleting_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.meeting_promises p
   where p.firm_id = old.firm_id and p.transcript_id = old.id and p.touched_at is null;
  return old;
end
$$;

revoke all on function public.meeting_transcripts_deleting_() from public, anon, authenticated;

create trigger meeting_transcripts_deleting before delete on public.meeting_transcripts
  for each row execute function public.meeting_transcripts_deleting_();

-- ── Activity lines ─────────────────────────────────────────────────────────

-- A counselor's line about a promise or a claimed meeting, written as the
-- caller: "Sarah marked a promise done for Emily Chen: “Send the essay
-- draft”." It names who did it (the member's first name) and the student,
-- and quotes at most the promise's first 60 characters; never a drop reason.
-- Activity is read by the firm's members only (a student's page, /me and the
-- student link never show it). The line is who, then p_did, then the
-- student, then p_tail. Answers the line.
create function public.meeting_line_(p_firm uuid, p_student uuid, p_did text, p_tail text)
returns public.activity
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  who text;
  student_name text;
  entry public.activity;
begin
  select nullif(split_part(btrim(m.display_name), ' ', 1), '') into who
    from public.firm_members m where m.firm_id = p_firm and m.user_id = caller;
  select btrim(s.first_name || ' ' || s.last_name) into student_name
    from public.students s where s.firm_id = p_firm and s.id = p_student;
  insert into public.activity (firm_id, student_id, actor, actor_user, text)
  values (p_firm, p_student, 'counselor', caller,
          coalesce(who, 'A counselor') || ' ' || p_did || ' ' || coalesce(student_name, 'a student') || p_tail)
  returning * into entry;
  return entry;
end
$$;

revoke all on function public.meeting_line_(uuid, uuid, text, text) from public, anon, authenticated;

-- The words of a promise as a line quotes them: its first 60 characters.
create function public.meeting_promise_quote_(p_what text)
returns text
language sql
immutable
set search_path = ''
as $$
  select '“' || case when char_length(btrim(p_what)) > 60 then rtrim(left(btrim(p_what), 60)) || '…' else btrim(p_what) end || '”'
$$;

revoke all on function public.meeting_promise_quote_(text) from public, anon, authenticated;

alter table public.meeting_promises enable row level security;
revoke all on table public.meeting_promises from public, anon, authenticated;
grant select on table public.meeting_promises to authenticated;
grant all on table public.meeting_promises to service_role;

create policy meeting_promises_select on public.meeting_promises
  for select to authenticated using (public.is_firm_member(firm_id));
-- No insert, update or delete policy and no grant: a member writes only
-- through the functions below.

-- ── Decision or to-do ──────────────────────────────────────────────────────

-- One agreement is a decision (its promise starts done) only when it was
-- decided, says no date, and its words, lower-cased with a leading "we",
-- "will" or "to" set aside, start with a decision word: apply, focus, keep,
-- stay, stick with, skip, drop, not, no, don't, won't, go with, choose,
-- chose, use, prioritize, aim for, target, prefer, decided, agreed.
-- Everything else is a to-do and starts open: anything with a date, anything
-- left undecided, anything starting with an action ("send", "write"), and any
-- text in Chinese. isDecision in shared/meetingPromises.ts is the same rule.
create function public.meeting_promise_is_decision_(p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  words text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return false;
  end if;
  if coalesce(jsonb_typeof(p -> 'decided'), '') <> 'boolean' or not (p ->> 'decided')::boolean then
    return false;
  end if;
  if coalesce(jsonb_typeof(p -> 'due'), 'null') <> 'null' then
    return false;
  end if;
  words := lower(btrim(replace(coalesce(p ->> 'what', ''), '’', '''')));
  words := regexp_replace(words, '^((we|will|to)\s+)+', '');
  return words ~ '^(apply|applying|focus|keep|stay|stick with|skip|drop|not|no|don''t|won''t|go with|choose|chose|use|prioriti[sz]e|aim for|target|prefer|decided|agreed)\M';
end
$$;

revoke all on function public.meeting_promise_is_decision_(jsonb) from public, anon, authenticated;

-- ── Promises from one transcript's agreements ─────────────────────────────

-- For a ready transcript T of meeting M:
--   1. M's promises from any transcript that nobody touched and that carry no
--      task are deleted;
--   2. the kept promises of M lose their place in their transcript's list;
--   3. each agreement of T, in order: a kept promise of M with the same who
--      and the same words (lower-cased, spaces squashed, end punctuation
--      dropped) stands for it (one from T takes the agreement's place again);
--      otherwise a new promise is made: open, or done when it is a decision;
--      a parent's promise names that parent when the name said matches
--      exactly one of the student's parents (whole name or first word).
-- Answers how many promises were made. Nothing for a transcript that is not
-- ready or has no agreements.
create function public.meeting_promises_from_transcript_(p_transcript uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  item jsonb;
  idx integer;
  said text;
  kept_id uuid;
  kept_transcript uuid;
  matched uuid[] := '{}';
  parent uuid;
  made integer := 0;
begin
  select x.id, x.firm_id, x.student_id, x.meeting_id, x.status, x.agreements into t
    from public.meeting_transcripts x where x.id = p_transcript;
  if t.id is null or t.status <> 'ready' or t.agreements is null or jsonb_typeof(t.agreements) <> 'array' then
    return 0;
  end if;

  delete from public.meeting_promises p
   where p.firm_id = t.firm_id and p.meeting_id = t.meeting_id and p.transcript_id is not null
     and p.touched_at is null and p.task_id is null;
  update public.meeting_promises p set agreement_index = null
   where p.firm_id = t.firm_id and p.meeting_id = t.meeting_id and p.agreement_index is not null;

  for item, idx in select e.value, (e.ord - 1)::integer from jsonb_array_elements(t.agreements) with ordinality e(value, ord) loop
    said := regexp_replace(regexp_replace(lower(btrim(item ->> 'what')), '\s+', ' ', 'g'), '[[:space:][:punct:]。！？，、]+$', '');
    select p.id, p.transcript_id into kept_id, kept_transcript
      from public.meeting_promises p
     where p.firm_id = t.firm_id and p.meeting_id = t.meeting_id and p.who = item ->> 'who'
       and not (p.id = any (matched))
       and regexp_replace(regexp_replace(lower(btrim(p.what)), '\s+', ' ', 'g'), '[[:space:][:punct:]。！？，、]+$', '') = said
     order by (p.transcript_id = t.id) desc, p.created_at
     limit 1;
    if kept_id is not null then
      matched := matched || kept_id;
      if kept_transcript = t.id then
        update public.meeting_promises p set agreement_index = idx where p.id = kept_id;
      end if;
      continue;
    end if;

    parent := null;
    if item ->> 'who' = 'parent' and nullif(btrim(coalesce(item ->> 'name', '')), '') is not null then
      select min(pa.id::text)::uuid into parent
        from public.parents pa
       where pa.firm_id = t.firm_id and pa.student_id = t.student_id
         and (lower(btrim(pa.name)) = lower(btrim(item ->> 'name')) or lower(split_part(btrim(pa.name), ' ', 1)) = lower(btrim(item ->> 'name')))
      having count(*) = 1;
    end if;

    insert into public.meeting_promises (firm_id, student_id, meeting_id, transcript_id, agreement_index, who, parent_id, name, what, due, status, at_seconds)
    values (
      t.firm_id, t.student_id, t.meeting_id, t.id, idx, item ->> 'who', parent,
      nullif(btrim(coalesce(item ->> 'name', '')), ''),
      btrim(item ->> 'what'),
      case when coalesce(jsonb_typeof(item -> 'due'), 'null') = 'string' then (item ->> 'due')::date end,
      case when public.meeting_promise_is_decision_(item) then 'done' else 'open' end,
      case when coalesce(jsonb_typeof(item -> 'at_seconds'), 'null') = 'number' then (item ->> 'at_seconds')::integer end
    );
    made := made + 1;
  end loop;
  return made;
end
$$;

revoke all on function public.meeting_promises_from_transcript_(uuid) from public, anon, authenticated;

-- ── Finishing a drafting run, now with the meeting's promises ─────────────

-- As in 20261215000022, unchanged but for one step: when p_agreements is
-- given, the meeting's promises are made from them in the same transaction
-- (meeting_promises_from_transcript_). Same arguments, so the server's call
-- and the grants stay as they were.
create or replace function public.save_transcript_drafts(
  p_transcript uuid,
  p_meeting_updated_at timestamptz,
  p_ai jsonb,
  p_recap jsonb,
  p_agreements jsonb,
  p_complete_meeting boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  m record;
  stamp timestamptz := now();
  meeting_stamp timestamptz;
begin
  select x.id, x.firm_id, x.meeting_id, x.status into t from public.meeting_transcripts x where x.id = p_transcript for update;
  if t.id is null then
    raise exception 'That transcript is not there.' using errcode = 'P0002';
  end if;
  if t.status <> 'ready' then
    raise exception 'That transcript was cancelled or replaced.' using errcode = '22023';
  end if;
  select x.id, x.updated_at, x.status into m from public.meetings x where x.id = t.meeting_id and x.firm_id = t.firm_id for update;
  if m.id is null then
    raise exception 'That meeting is not there.' using errcode = 'P0002';
  end if;
  if p_meeting_updated_at is not null and m.updated_at is distinct from p_meeting_updated_at then
    raise exception 'Someone else changed this meeting just before.' using errcode = 'PT409', detail = m.updated_at::text;
  end if;
  if p_ai is not null and (
    jsonb_typeof(p_ai) <> 'object' or jsonb_typeof(p_ai -> 'auto') <> 'object'
    or (p_ai -> 'auto' ->> 'transcriptId') is distinct from t.id::text
    or jsonb_typeof(p_ai -> 'auto' -> 'at') <> 'string'
  ) then
    raise exception 'Drafts from a transcript name that transcript.' using errcode = '22023';
  end if;
  if p_recap is not null and jsonb_typeof(p_recap) <> 'object' then
    raise exception 'A recap is an object.' using errcode = '22023';
  end if;

  if p_ai is not null or (coalesce(p_complete_meeting, false) and m.status = 'scheduled') then
    update public.meetings x
       set ai = case when p_ai is null then x.ai else p_ai end,
           recap = case when p_ai is null then x.recap else p_recap end,
           status = case when coalesce(p_complete_meeting, false) then 'completed' else x.status end
     where x.id = m.id
    returning x.updated_at into meeting_stamp;
  else
    meeting_stamp := m.updated_at;
  end if;

  update public.meeting_transcripts x
     set agreements = coalesce(p_agreements, x.agreements),
         draft_status = 'ready', drafted_at = stamp, draft_error = null
   where x.id = t.id;

  if p_agreements is not null then
    perform public.meeting_promises_from_transcript_(t.id);
  end if;

  return jsonb_build_object('meeting_updated_at', meeting_stamp, 'drafted_at', stamp);
end
$$;

revoke all on function public.save_transcript_drafts(uuid, timestamptz, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.save_transcript_drafts(uuid, timestamptz, jsonb, jsonb, jsonb, boolean) to service_role;

-- ── Claiming a meeting ─────────────────────────────────────────────────────

-- A member of the meeting's firm makes a meeting with no counselor (made
-- before counselor_id existed, or its counselor left) their own. A meeting
-- already theirs answers as it is; one with another counselor is refused
-- with PT409. A claim writes an Activity line naming who claimed it and the
-- student. Answers { counselor_id, updated_at, activity } (activity only when
-- this call claimed it).
create function public.claim_meeting(p_meeting uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  m record;
  answer jsonb;
  entry public.activity;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select x.id, x.firm_id, x.student_id, x.date, x.counselor_id, x.updated_at into m from public.meetings x where x.id = p_meeting for update;
  if m.id is null or not public.is_firm_member(m.firm_id) then
    raise exception 'That meeting is not in your firm.' using errcode = '42501';
  end if;
  if m.counselor_id = caller then
    return jsonb_build_object('counselor_id', m.counselor_id, 'updated_at', m.updated_at);
  end if;
  if m.counselor_id is not null then
    raise exception 'This meeting already has a counselor.' using errcode = 'PT409';
  end if;
  update public.meetings x set counselor_id = caller
   where x.id = m.id and x.counselor_id is null
  returning jsonb_build_object('counselor_id', x.counselor_id, 'updated_at', x.updated_at) into answer;
  if answer is null then
    raise exception 'This meeting already has a counselor.' using errcode = 'PT409';
  end if;
  entry := public.meeting_line_(m.firm_id, m.student_id, 'claimed the meeting with', ' on ' || to_char(m.date, 'FMMon FMDD, YYYY') || '.');
  return answer || jsonb_build_object('activity', to_jsonb(entry));
end
$$;

revoke all on function public.claim_meeting(uuid) from public, anon;
grant execute on function public.claim_meeting(uuid) to authenticated, service_role;

-- ── A member's changes to a promise ────────────────────────────────────────

-- Each takes the promise for update and refuses one outside the caller's firm
-- with the same words as one that is not there. Each answers the promise row.

-- Open, done or dropped. Done is refused on a linked promise (its task is
-- what gets marked done). Dropped unlinks it and keeps an optional reason of
-- at most 200 characters; open and done clear the reason. A change of status
-- writes an Activity line (marked done, dropped, reopened) naming who and the
-- student, quoting the promise's first 60 characters, never the reason; the
-- answer then carries it as "activity".
create function public.set_promise_status(p_promise uuid, p_status text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  p record;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  answer jsonb;
  entry public.activity;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select x.id, x.firm_id, x.student_id, x.task_id, x.status, x.what into p from public.meeting_promises x where x.id = p_promise for update;
  if p.id is null or not public.is_firm_member(p.firm_id) then
    raise exception 'That promise is not in your firm.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('open', 'done', 'dropped') then
    raise exception 'A promise is open, done or dropped.' using errcode = '22023';
  end if;
  if p_status = 'done' and p.task_id is not null then
    raise exception 'Mark its task done.' using errcode = '22023';
  end if;
  if p_status = 'dropped' and char_length(reason) > 200 then
    raise exception 'Say why in 200 characters or fewer.' using errcode = '22023';
  end if;
  update public.meeting_promises x
     set status = p_status,
         dropped_reason = case when p_status = 'dropped' then reason end,
         task_id = case when p_status = 'dropped' then null else x.task_id end,
         link_kind = case when p_status = 'dropped' then null else x.link_kind end,
         touched_at = now()
   where x.id = p.id
  returning to_jsonb(x) into answer;
  if p_status <> p.status then
    entry := public.meeting_line_(p.firm_id, p.student_id,
      case p_status when 'done' then 'marked a promise done for' when 'dropped' then 'dropped a promise for' else 'reopened a promise for' end,
      ': ' || public.meeting_promise_quote_(p.what) || '.');
    answer := answer || jsonb_build_object('activity', to_jsonb(entry));
  end if;
  return answer;
end
$$;

revoke all on function public.set_promise_status(uuid, text, text) from public, anon;
grant execute on function public.set_promise_status(uuid, text, text) to authenticated, service_role;

-- Links a promise to a task of the same student: 'auto' (the browser, when a
-- drafted task from the same moment is approved), 'confirmed' (a suggestion
-- the counselor accepted) or 'manual'. The promise becomes open (it follows
-- its task from now on). A dropped promise is reopened first. An automatic
-- link does not count as the counselor's touch and writes no Activity line;
-- a confirmed or manual one to a different task does (who, the student, the
-- task's and the promise's first 60 characters), carried as "activity".
create function public.link_promise(p_promise uuid, p_task uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  p record;
  answer jsonb;
  entry public.activity;
  task_title text;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select x.id, x.firm_id, x.student_id, x.status, x.task_id, x.what into p from public.meeting_promises x where x.id = p_promise for update;
  if p.id is null or not public.is_firm_member(p.firm_id) then
    raise exception 'That promise is not in your firm.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('auto', 'confirmed', 'manual') then
    raise exception 'A link is auto, confirmed or manual.' using errcode = '22023';
  end if;
  if p.status = 'dropped' then
    raise exception 'Reopen this promise first.' using errcode = '22023';
  end if;
  if p_task is null or not exists (
    select 1 from public.tasks k where k.id = p_task and k.firm_id = p.firm_id and k.student_id = p.student_id
  ) then
    raise exception 'Choose a task of this student.' using errcode = '22023';
  end if;
  update public.meeting_promises x
     set task_id = p_task, link_kind = p_kind, status = 'open', dropped_reason = null,
         touched_at = case when p_kind = 'auto' then x.touched_at else now() end
   where x.id = p.id
  returning to_jsonb(x) into answer;
  if p_kind <> 'auto' and p.task_id is distinct from p_task then
    select k.title into task_title from public.tasks k where k.id = p_task;
    entry := public.meeting_line_(p.firm_id, p.student_id, 'linked a promise for',
      ' to the task ' || public.meeting_promise_quote_(task_title) || ': ' || public.meeting_promise_quote_(p.what) || '.');
    answer := answer || jsonb_build_object('activity', to_jsonb(entry));
  end if;
  return answer;
end
$$;

revoke all on function public.link_promise(uuid, uuid, text) from public, anon;
grant execute on function public.link_promise(uuid, uuid, text) to authenticated, service_role;

-- Takes a promise off its task; the promise keeps its status (open). When it
-- was linked, writes an Activity line (who, the student, the promise's first
-- 60 characters), carried as "activity".
create function public.unlink_promise(p_promise uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  p record;
  answer jsonb;
  entry public.activity;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select x.id, x.firm_id, x.student_id, x.task_id, x.what into p from public.meeting_promises x where x.id = p_promise for update;
  if p.id is null or not public.is_firm_member(p.firm_id) then
    raise exception 'That promise is not in your firm.' using errcode = '42501';
  end if;
  update public.meeting_promises x
     set task_id = null, link_kind = null, touched_at = now()
   where x.id = p.id
  returning to_jsonb(x) into answer;
  if p.task_id is not null then
    entry := public.meeting_line_(p.firm_id, p.student_id, 'unlinked a promise for', ' from its task: ' || public.meeting_promise_quote_(p.what) || '.');
    answer := answer || jsonb_build_object('activity', to_jsonb(entry));
  end if;
  return answer;
end
$$;

revoke all on function public.unlink_promise(uuid) from public, anon;
grant execute on function public.unlink_promise(uuid) to authenticated, service_role;

-- ── Backfill ───────────────────────────────────────────────────────────────

-- Promises from what was agreed in every ready transcript already saved.
-- Replaced transcripts are left out (their meeting has a newer one). No task
-- is linked here: the screen suggests the likely task instead.
select public.meeting_promises_from_transcript_(x.id)
  from public.meeting_transcripts x
 where x.status = 'ready' and x.agreements is not null and jsonb_typeof(x.agreements) = 'array' and jsonb_array_length(x.agreements) > 0;
