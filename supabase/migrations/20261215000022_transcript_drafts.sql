-- Meeting transcripts, part 2: the data for automatic drafting
-- (docs/transcripts/PLAN-2.md sections 6.1 and 6.2). Add only.
--
--   meeting_transcripts   gains six columns, all written by the server
--                         (service role) only; members of the firm keep their
--                         read of every column but ai_units (a column grant):
--                           condensed     notes made from a long transcript,
--                                         part by part, <= 40,000 characters
--                           agreements    "what was agreed": an array of at
--                                         most 40 { who, name, what, due,
--                                         decided, at_seconds, quote }, its
--                                         shape checked here
--                           draft_status  queued, drafting, ready, failed,
--                                         skipped_budget; null: never queued
--                           drafted_at    the claim time while drafting, the
--                                         finish time once ready
--                           draft_error   a short code (never model text)
--                           ai_units      AI units taken for this transcript
--                                         (condensing, drafting, agreements,
--                                         "Draft messages too"), only ever added to
--   add_transcript_ai_units()  the server's one way to add to ai_units, as each
--                         unit is taken (so a run that stops short or fails
--                         still counts what it took).
--   transcript_ai_units_week()  an owner's line in Settings: units and meetings
--                         over the firm's transcripts ready in the last 7 days.
--   save_transcript_drafts()  the server's one way to finish a drafting run:
--                         the meeting's drafts, the transcript's agreements and
--                         its status, all in one transaction, refused with
--                         PT409 when the meeting changed since the run read it.
--   meetings_keep_server_drafts_  a trigger: a signed-in person's save of a
--                         meeting cannot erase drafts the server wrote from a
--                         transcript (a page holding an older copy of the
--                         meeting). The server is not held.
--
-- "What was agreed" is for counselors: only members of the firm read it; the
-- student page, /me and the student routes never read meeting_transcripts.
-- Deletion: the columns go with their row (Delete transcript, or its meeting,
-- student or firm), so nothing new is left behind.
--
-- Named one after the latest version in either list on Dec 6, 2026: remote
-- (`npx supabase migration list --remote`, project Platinum) ends at
-- 20261215000020 and local files at 20261215000021 (part 1, not pushed).
--
-- Not pushed.

-- ── The agreements' shape ──────────────────────────────────────────────────

-- An array of at most 40 objects, each with exactly these keys:
--   who         'student', 'parent', 'counselor' or 'other' (required)
--   name        the person's name as said, at most 200 characters, or null
--   what        what was agreed, 1 to 300 characters (required)
--   due         a date (YYYY-MM-DD), or null
--   decided     true when decided, false when still open (required)
--   at_seconds  where in the transcript it was said, a whole number of
--               seconds from 0 to 14,400, or null
--   quote       a short quote from the transcript, 1 to 200 characters
--               (required)
-- A key left out counts as null. Anything else is refused.
create function public.transcript_agreements_valid(p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  item jsonb;
  k text;
begin
  if p is null then
    return true;
  end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 40 then
    return false;
  end if;
  for item in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(item) <> 'object' then
      return false;
    end if;
    for k in select jsonb_object_keys(item) loop
      if k not in ('who', 'name', 'what', 'due', 'decided', 'at_seconds', 'quote') then
        return false;
      end if;
    end loop;
    if coalesce(jsonb_typeof(item -> 'who'), '') <> 'string' or item ->> 'who' not in ('student', 'parent', 'counselor', 'other') then
      return false;
    end if;
    if coalesce(jsonb_typeof(item -> 'name'), 'null') not in ('null', 'string') or coalesce(char_length(item ->> 'name'), 0) > 200 then
      return false;
    end if;
    if coalesce(jsonb_typeof(item -> 'what'), '') <> 'string' or char_length(btrim(item ->> 'what')) = 0 or char_length(item ->> 'what') > 300 then
      return false;
    end if;
    if coalesce(jsonb_typeof(item -> 'due'), 'null') <> 'null' then
      if jsonb_typeof(item -> 'due') <> 'string' or (item ->> 'due') !~ '^\d{4}-\d{2}-\d{2}$' then
        return false;
      end if;
      -- A day that does not exist (2027-02-30) is refused by the cast itself.
      perform (item ->> 'due')::date;
    end if;
    if coalesce(jsonb_typeof(item -> 'decided'), '') <> 'boolean' then
      return false;
    end if;
    if coalesce(jsonb_typeof(item -> 'at_seconds'), 'null') <> 'null' then
      if jsonb_typeof(item -> 'at_seconds') <> 'number'
         or (item ->> 'at_seconds')::numeric <> trunc((item ->> 'at_seconds')::numeric)
         or (item ->> 'at_seconds')::numeric not between 0 and 14400 then
        return false;
      end if;
    end if;
    if coalesce(jsonb_typeof(item -> 'quote'), '') <> 'string' or char_length(btrim(item ->> 'quote')) = 0 or char_length(item ->> 'quote') > 200 then
      return false;
    end if;
  end loop;
  return true;
end
$$;

revoke all on function public.transcript_agreements_valid(jsonb) from public, anon, authenticated;
grant execute on function public.transcript_agreements_valid(jsonb) to service_role;

-- ── meeting_transcripts: the drafting columns ──────────────────────────────

alter table public.meeting_transcripts add column condensed text check (char_length(condensed) <= 40000);
alter table public.meeting_transcripts add column agreements jsonb;
alter table public.meeting_transcripts add column draft_status text check (draft_status in ('queued', 'drafting', 'ready', 'failed', 'skipped_budget'));
alter table public.meeting_transcripts add column drafted_at timestamptz;
-- A code such as model_failed, timeout or meeting_changed: lower case and
-- underscores, never words from the model or the transcript.
alter table public.meeting_transcripts add column draft_error text check (draft_error ~ '^[a-z_]{1,40}$');

-- Units of the firm's AI allowance taken for this transcript. Only ever added
-- to, by add_transcript_ai_units(); read only by transcript_ai_units_week().
alter table public.meeting_transcripts add column ai_units integer not null default 0 check (ai_units >= 0);

-- Members read every column but ai_units (what a transcript cost is the
-- owner's, through transcript_ai_units_week()). A column grant is ignored
-- while a table-wide select exists, so the table-wide select goes first.
revoke select on table public.meeting_transcripts from authenticated;
grant select (
  id, firm_id, student_id, meeting_id, source, status, capture, language, body, segments,
  audio_seconds, parts, consent_ticked, created_by, created_at, ready_at, failed_at, error_code,
  condensed, agreements, draft_status, drafted_at, draft_error
) on table public.meeting_transcripts to authenticated;

alter table public.meeting_transcripts add constraint meeting_transcripts_agreements_shape
  check (public.transcript_agreements_valid(agreements));
-- Only a ready transcript is drafted from; a replaced one keeps what it had.
alter table public.meeting_transcripts add constraint meeting_transcripts_draft_when_ready
  check (draft_status is null or status in ('ready', 'replaced'));
-- Drafting and ready carry their time; an error code only on a failure.
alter table public.meeting_transcripts add constraint meeting_transcripts_draft_times
  check (draft_status is null or draft_status not in ('drafting', 'ready') or drafted_at is not null);
alter table public.meeting_transcripts add constraint meeting_transcripts_draft_error_on_failure
  check (draft_error is null or draft_status = 'failed');

-- What a run looks for: work queued or under way.
create index meeting_transcripts_drafting_idx on public.meeting_transcripts (firm_id, draft_status)
  where draft_status in ('queued', 'drafting');

-- ── What drafting cost ─────────────────────────────────────────────────────

-- The server only: p_units (1 to 100) more units taken for this transcript.
-- Called as the units are taken, before the model call, so a run that stops
-- short, fails or is retried still counts every unit. Answers the new total,
-- or null when the transcript is gone.
create function public.add_transcript_ai_units(p_transcript uuid, p_units integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer;
begin
  if p_units is null or p_units < 1 or p_units > 100 then
    raise exception 'Units are 1 to 100.' using errcode = '22023';
  end if;
  update public.meeting_transcripts x set ai_units = x.ai_units + p_units where x.id = p_transcript returning x.ai_units into total;
  return total;
end
$$;

revoke all on function public.add_transcript_ai_units(uuid, integer) from public, anon, authenticated;
grant execute on function public.add_transcript_ai_units(uuid, integer) to service_role;

-- An owner of the firm only (Settings, "Recording and drafting"): the units
-- taken for the firm's transcripts that became ready in the last 7 days
-- (ready_at, so a retry days later counts with its transcript), and how many
-- meetings those were. Anyone else is refused with 42501.
create function public.transcript_ai_units_week(p_firm uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.is_firm_owner(p_firm) then
    raise exception 'Only the firm’s owner sees this.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'units', coalesce(sum(x.ai_units), 0)::int,
    'meetings', count(distinct x.meeting_id) filter (where x.ai_units > 0)::int
  ) into result
  from public.meeting_transcripts x
  where x.firm_id = p_firm and x.ready_at >= now() - interval '7 days';
  return result;
end
$$;

revoke all on function public.transcript_ai_units_week(uuid) from public, anon;
grant execute on function public.transcript_ai_units_week(uuid) to authenticated, service_role;

-- ── Finishing a drafting run, all at once ──────────────────────────────────

-- The server only, after a run has drafted from a ready transcript. In one
-- transaction:
--   1. the transcript must still be ready (not replaced, cancelled or gone);
--   2. its meeting is locked; when p_meeting_updated_at is given and the
--      meeting's updated_at is no longer that, nothing is saved and the call
--      is refused with PT409 (the run reads the meeting again and merges);
--   3. p_ai not null: the meeting's ai becomes p_ai and its recap p_recap
--      (null clears it). p_ai must carry ai.auto with this transcript's id
--      (so the trigger below can tell server drafts from a stale save).
--      p_ai null leaves the meeting's drafts as they are (a counselor's own
--      drafts from notes) and p_recap is not used;
--   4. p_complete_meeting: a meeting still scheduled becomes completed;
--   5. p_agreements not null replaces the transcript's agreements (null
--      keeps them); draft_status 'ready', drafted_at now, draft_error null.
-- Answers { meeting_updated_at, drafted_at }.
create function public.save_transcript_drafts(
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

  return jsonb_build_object('meeting_updated_at', meeting_stamp, 'drafted_at', stamp);
end
$$;

revoke all on function public.save_transcript_drafts(uuid, timestamptz, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.save_transcript_drafts(uuid, timestamptz, jsonb, jsonb, jsonb, boolean) to service_role;

-- ── A browser save keeps the server's drafts ───────────────────────────────

-- The server writes a meeting's drafts (ai, with ai.auto naming the
-- transcript and the time) behind pages that may still hold an older copy of
-- the meeting. A signed-in save whose ai does not carry the stored ai.auto
-- (same transcriptId and at) is from such a page: it keeps the stored ai,
-- recap and status, and the rest of the save (title, notes, time) goes
-- through. A page that has the server's drafts carries ai.auto unchanged on
-- every edit (approve, discard, edit), so those saves are not held. The
-- server (service role) is not held.
create function public.meetings_keep_server_drafts_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and jsonb_typeof(old.ai -> 'auto') = 'object'
     and (
       new.ai is null
       or (new.ai -> 'auto' -> 'transcriptId') is distinct from (old.ai -> 'auto' -> 'transcriptId')
       or (new.ai -> 'auto' -> 'at') is distinct from (old.ai -> 'auto' -> 'at')
     ) then
    new.ai := old.ai;
    new.recap := old.recap;
    new.status := old.status;
  end if;
  return new;
end
$$;

revoke all on function public.meetings_keep_server_drafts_() from public, anon, authenticated;

create trigger meetings_keep_server_drafts before update on public.meetings
  for each row execute function public.meetings_keep_server_drafts_();
