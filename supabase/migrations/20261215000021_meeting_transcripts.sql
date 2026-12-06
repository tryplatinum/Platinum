-- Meeting transcripts, part 1: the data (docs/transcripts/PLAN.md section 3).
--
--   meeting_transcripts   one standard transcript of a meeting, whatever its
--                         source: the browser recorder, an uploaded audio or
--                         text file, a Zoom cloud recording, a Meet recording,
--                         or pasted notes. Members of the firm read it. Nobody
--                         writes it from a browser: every write is the
--                         server's (service role), after identify() and a firm
--                         check. A student reads nothing here.
--   ready_transcript()    the server's one way to make a transcript ready. The
--                         meeting's older ready one becomes 'replaced' in the
--                         same call, so a meeting has one ready transcript.
--   recordings_to_remove  a server-only list of audio prefixes left behind
--                         when a transcript row goes (its student, meeting or
--                         firm deleted). The server removes those objects from
--                         the `recordings` bucket and forgets the note, like
--                         stored_files_to_remove for documents.
--   students              recording consent: when, by whom (always the member
--                         who recorded it, never from a request), how, who
--                         agreed (a parent or guardian of the student, or the
--                         student at 18 or over), and a family's opt-out,
--                         which wins over consent. Changed
--                         only through set_recording_consent(); a saved
--                         students row keeps them as they are.
--   meetings              counselor_id, the member who scheduled the meeting.
--                         Automatic recording arms only in that member's
--                         browser, and Zoom recordings are fetched only with
--                         that member's connection. Kept as it is on every
--                         later save; emptied if they leave the firm.
--   counselor_profiles    auto_record, the member's own switch "Start
--                         recording automatically when a meeting starts". The
--                         row is already private to its member.
--   storage `recordings`  a private bucket for audio and transcript files.
--                         Path firm/meeting/transcript/chunk-PPP-NNN (part,
--                         slice). No policy for any signed-in person: the
--                         browser uploads only through a one-time signed
--                         upload URL made by the server, and only the server
--                         reads and deletes. 25 MB per object; the server
--                         refuses a new upload URL once the firm's recordings
--                         total 500 MB (counted by the server, not here).
--
-- Audio is deleted by the server as soon as its transcript is saved, or 24
-- hours after a final failure (failed_at starts the clock).
--
-- Named one after the latest version in either list on Dec 5, 2026: remote
-- (`npx supabase migration list --remote`, project Platinum) and local files
-- both end at 20261215000020. Another branch may take this number as well;
-- whichever merges second renames.
--
-- Not pushed.

-- ── meeting_transcripts ────────────────────────────────────────────────────

create table public.meeting_transcripts (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  meeting_id uuid not null,
  source text not null check (source in ('recorder', 'upload_audio', 'upload_text', 'zoom_cloud', 'meet_drive', 'paste')),
  status text not null check (status in ('recording', 'uploading', 'transcribing', 'ready', 'failed', 'cancelled', 'replaced')),
  -- What the browser recorder heard: the counselor's microphone, or the
  -- microphone mixed with the call's tab audio. Null for anything not
  -- recorded in Platinum.
  capture text check (capture in ('mic', 'mic_and_tab')),
  language text check (char_length(language) <= 20),
  body text check (char_length(body) <= 400000),
  -- [{ start, end, speaker | null, text }], in seconds.
  segments jsonb check (jsonb_typeof(segments) = 'array' and pg_column_size(segments) <= 4194304),
  audio_seconds integer check (audio_seconds between 0 and 14400),
  -- [{ seconds, chunks, done }]: one entry a part of at most 10 minutes, so
  -- parts are transcribed one call at a time and their times are merged.
  parts jsonb check (jsonb_typeof(parts) = 'array' and jsonb_array_length(parts) <= 100),
  -- The counselor's one-time tick "I have the family's consent to keep this
  -- transcript", on a transcript file without consent on record.
  consent_ticked boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  failed_at timestamptz,
  error_code text check (error_code in ('groq_failed', 'too_large', 'no_audio', 'consent', 'expired', 'unreadable')),
  unique (firm_id, id),
  check (capture is null or source = 'recorder'),
  check (status not in ('ready', 'replaced') or (ready_at is not null and body is not null)),
  check (status <> 'failed' or failed_at is not null),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, meeting_id) references public.meetings (firm_id, id) on delete cascade
);

create index meeting_transcripts_meeting_idx on public.meeting_transcripts (firm_id, meeting_id, created_at);
create index meeting_transcripts_student_idx on public.meeting_transcripts (firm_id, student_id);
-- What the sweep looks at: unfinished work and failures.
create index meeting_transcripts_open_idx on public.meeting_transcripts (firm_id, status)
  where status in ('recording', 'uploading', 'transcribing', 'failed', 'cancelled');
-- One ready transcript per meeting, and one recording at a time.
create unique index meeting_transcripts_one_ready on public.meeting_transcripts (firm_id, meeting_id) where status = 'ready';
create unique index meeting_transcripts_one_recording on public.meeting_transcripts (firm_id, meeting_id) where status = 'recording';

-- The meeting is this student's. A row never moves to another firm, student,
-- meeting or source, and never changes who made it.
create function public.meeting_transcript_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (
    new.firm_id is distinct from old.firm_id or new.student_id is distinct from old.student_id
    or new.meeting_id is distinct from old.meeting_id or new.source is distinct from old.source
    or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
  ) then
    raise exception 'A transcript stays with its meeting, source and maker.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.meetings m where m.id = new.meeting_id and m.firm_id = new.firm_id and m.student_id = new.student_id
  ) then
    raise exception 'A transcript belongs to a meeting of the same student.' using errcode = '23514';
  end if;
  return new;
end
$$;

revoke all on function public.meeting_transcript_written_() from public, anon, authenticated;

create trigger meeting_transcript_written before insert or update on public.meeting_transcripts
  for each row execute function public.meeting_transcript_written_();

alter table public.meeting_transcripts enable row level security;
revoke all on table public.meeting_transcripts from public, anon, authenticated;
grant select on table public.meeting_transcripts to authenticated;
grant all on table public.meeting_transcripts to service_role;

create policy meeting_transcripts_select on public.meeting_transcripts
  for select to authenticated using (public.is_firm_member(firm_id));
-- No insert, update or delete policy: every write is the server's.

-- Makes a transcript ready with its text, and marks the meeting's older ready
-- transcript 'replaced' first, in the same call. The server only. Answers the
-- time it became ready.
create function public.ready_transcript(p_transcript uuid, p_body text, p_segments jsonb, p_language text, p_seconds integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  stamp timestamptz := now();
begin
  select x.id, x.firm_id, x.meeting_id, x.status into t from public.meeting_transcripts x where x.id = p_transcript for update;
  if t.id is null then
    raise exception 'That transcript is not there.' using errcode = 'P0002';
  end if;
  if t.status in ('cancelled', 'replaced') then
    raise exception 'That transcript was cancelled or replaced.' using errcode = '22023';
  end if;
  update public.meeting_transcripts x set status = 'replaced'
   where x.firm_id = t.firm_id and x.meeting_id = t.meeting_id and x.status = 'ready' and x.id <> t.id;
  update public.meeting_transcripts x
     set status = 'ready', body = coalesce(p_body, ''), segments = p_segments, language = p_language,
         audio_seconds = coalesce(p_seconds, x.audio_seconds), ready_at = stamp, failed_at = null, error_code = null
   where x.id = t.id;
  return stamp;
end
$$;

revoke all on function public.ready_transcript(uuid, text, jsonb, text, integer) from public, anon, authenticated;
grant execute on function public.ready_transcript(uuid, text, jsonb, text, integer) to service_role;

-- ── Audio left behind ──────────────────────────────────────────────────────

-- A transcript row that goes (by itself, or with its meeting, student or
-- firm) notes its audio prefix here. The server removes every object under it
-- from the `recordings` bucket, then forgets the note. No foreign key to
-- firms, so a note outlives the firm's rows; it holds the prefix and nothing
-- else. Only the server reads or writes it.
create table public.recordings_to_remove (
  id bigserial primary key,
  firm_id uuid not null,
  prefix text not null check (split_part(prefix, '/', 1) = firm_id::text and char_length(prefix) <= 200),
  noted_at timestamptz not null default now()
);

create index recordings_to_remove_firm on public.recordings_to_remove (firm_id, id);

alter table public.recordings_to_remove enable row level security;
revoke all on table public.recordings_to_remove from public, anon, authenticated;
grant select, insert, delete on table public.recordings_to_remove to service_role;
grant usage on sequence public.recordings_to_remove_id_seq to service_role;
revoke all on sequence public.recordings_to_remove_id_seq from public, anon, authenticated;

create function public.note_recording_removal_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.recordings_to_remove (firm_id, prefix)
  values (old.firm_id, old.firm_id::text || '/' || old.meeting_id::text || '/' || old.id::text || '/');
  return old;
end
$$;

revoke all on function public.note_recording_removal_() from public, anon, authenticated;

create trigger meeting_transcripts_note_recording_removal after delete on public.meeting_transcripts
  for each row execute function public.note_recording_removal_();

-- ── Recording consent on students ──────────────────────────────────────────

alter table public.students add column recording_consent_at timestamptz;
alter table public.students add column recording_consent_by uuid references auth.users (id) on delete set null;
alter table public.students add column recording_consent_method text check (recording_consent_method in ('written', 'verbal', 'email'));
alter table public.students add column recording_opt_out boolean not null default false;
-- Who agreed: a parent or a guardian (one of this student's parents rows), or
-- the student, 18 or over. The parent is kept by id; if that parent row is
-- deleted the party stays and the id empties.
alter table public.students add column recording_consent_party text check (recording_consent_party in ('parent', 'guardian', 'student_adult'));
alter table public.students add column recording_consent_parent_id uuid;
alter table public.students add constraint students_recording_consent_whole
  check ((recording_consent_at is null) = (recording_consent_method is null)
     and (recording_consent_at is null) = (recording_consent_party is null));
alter table public.students add constraint students_recording_consent_parent_party
  check (recording_consent_parent_id is null or recording_consent_party in ('parent', 'guardian'));
-- The parent who agreed is a parent of this student, in this firm.
alter table public.parents add constraint parents_firm_student_id_key unique (firm_id, student_id, id);
alter table public.students add constraint students_recording_consent_parent_fkey
  foreign key (firm_id, id, recording_consent_parent_id) references public.parents (firm_id, student_id, id)
  on delete set null (recording_consent_parent_id);

-- The store saves a whole students row without these columns, which would
-- empty them. For a signed-in person they keep their value on every save and
-- change only through set_recording_consent(). A new row from a browser starts
-- with no consent (an opt-out it carries is kept: it only ever stops
-- recording). The server (service role) is not held.
create function public.students_keep_recording_consent_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.recording_consent_at := null;
      new.recording_consent_by := null;
      new.recording_consent_method := null;
      new.recording_consent_party := null;
      new.recording_consent_parent_id := null;
      new.recording_opt_out := coalesce(new.recording_opt_out, false);
    else
      new.recording_consent_at := old.recording_consent_at;
      new.recording_consent_by := old.recording_consent_by;
      new.recording_consent_method := old.recording_consent_method;
      new.recording_consent_party := old.recording_consent_party;
      new.recording_consent_parent_id := old.recording_consent_parent_id;
      new.recording_opt_out := old.recording_opt_out;
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.students_keep_recording_consent_() from public, anon, authenticated;

create trigger students_keep_recording_consent before insert or update on public.students
  for each row execute function public.students_keep_recording_consent_();

-- Records a family's consent to recording, or takes it back, and the opt-out.
-- A member of the student's firm. p_method null means no consent on record;
-- p_at is when they agreed (null: now), never in the future. p_party is who
-- agreed: 'parent' or 'guardian' with p_parent one of this student's parents,
-- or 'student_adult' (the student, 18 or over) with no parent. The member who
-- calls is recorded as recording_consent_by. Answers the six values and the
-- student's new updated_at, which the page's next save of the student expects.
create function public.set_recording_consent(p_student uuid, p_method text, p_at timestamptz, p_opt_out boolean, p_party text, p_parent uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  s record;
  agreed timestamptz;
  answer jsonb;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select x.id, x.firm_id, x.recording_consent_party as party, x.recording_consent_parent_id as parent_id into s
    from public.students x where x.id = p_student for update;
  if s.id is null or not public.is_firm_member(s.firm_id) then
    raise exception 'That student is not in your firm.' using errcode = '42501';
  end if;
  if p_method is not null and p_method not in ('written', 'verbal', 'email') then
    raise exception 'Consent is written, verbal or by email.' using errcode = '22023';
  end if;
  if p_method is not null then
    if p_party is null or p_party not in ('parent', 'guardian', 'student_adult') then
      raise exception 'Say who agreed: a parent, a guardian, or the student at 18 or over.' using errcode = '22023';
    end if;
    if p_party = 'student_adult' and p_parent is not null then
      raise exception 'Say who agreed: a parent, a guardian, or the student at 18 or over.' using errcode = '22023';
    end if;
    -- The party on record kept as it is (its parent since deleted, say) when
    -- only the opt-out changes.
    if p_party in ('parent', 'guardian') and not (p_party = s.party and p_parent is null and s.parent_id is null) and (p_parent is null or not exists (
      select 1 from public.parents pa where pa.id = p_parent and pa.firm_id = s.firm_id and pa.student_id = s.id
    )) then
      raise exception 'Choose a parent of this student.' using errcode = '22023';
    end if;
  end if;
  agreed := case when p_method is null then null else coalesce(p_at, now()) end;
  if agreed is not null and (agreed > now() + interval '1 day' or agreed < timestamptz '2000-01-01') then
    raise exception 'The day consent was given cannot be in the future.' using errcode = '22023';
  end if;
  update public.students x
     set recording_consent_at = agreed,
         recording_consent_by = case when agreed is null then null else caller end,
         recording_consent_method = p_method,
         recording_consent_party = case when agreed is null then null else p_party end,
         recording_consent_parent_id = case when agreed is null or p_party = 'student_adult' then null else p_parent end,
         recording_opt_out = coalesce(p_opt_out, false)
   where x.id = s.id
  returning jsonb_build_object(
    'recording_consent_at', x.recording_consent_at,
    'recording_consent_by', x.recording_consent_by,
    'recording_consent_method', x.recording_consent_method,
    'recording_consent_party', x.recording_consent_party,
    'recording_consent_parent_id', x.recording_consent_parent_id,
    'recording_opt_out', x.recording_opt_out,
    'updated_at', x.updated_at)
  into answer;
  return answer;
end
$$;

revoke all on function public.set_recording_consent(uuid, text, timestamptz, boolean, text, uuid) from public, anon;
grant execute on function public.set_recording_consent(uuid, text, timestamptz, boolean, text, uuid) to authenticated, service_role;

-- ── Whose meeting it is ────────────────────────────────────────────────────

-- The member who scheduled the meeting (the Schedule dialog, an approved
-- assistant card, a linked Google event): the browser sets it to the caller.
-- Null for meetings made before this, and when that member leaves the firm; a
-- meeting with no counselor never arms by itself (the Record button still
-- works for any member).
alter table public.meetings add column counselor_id uuid;
alter table public.meetings add constraint meetings_counselor_fkey
  foreign key (firm_id, counselor_id) references public.firm_members (firm_id, user_id)
  on delete set null (counselor_id);
create index meetings_counselor_idx on public.meetings (firm_id, counselor_id) where counselor_id is not null;

-- A whole-row save from a browser keeps the meeting's counselor as it is. A
-- save naming another member is refused, so a meeting is never moved into
-- someone else's name after it is made; a save that leaves it out (or a page
-- still holding a counselor who has since left) keeps what is there. The
-- server (service role) is not held.
create function public.meetings_keep_counselor_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and new.counselor_id is distinct from old.counselor_id then
    if new.counselor_id is not null and old.counselor_id is not null then
      raise exception 'A meeting stays with the counselor who scheduled it.' using errcode = '42501';
    end if;
    new.counselor_id := old.counselor_id;
  end if;
  return new;
end
$$;

revoke all on function public.meetings_keep_counselor_() from public, anon, authenticated;

create trigger meetings_keep_counselor before update on public.meetings
  for each row execute function public.meetings_keep_counselor_();

-- ── The counselor's own switch ─────────────────────────────────────────────

-- On the member's own counselor_profiles row, which only that member reads
-- and writes. Off unless they turn it on; with it off, a Record button stays.
alter table public.counselor_profiles add column auto_record boolean not null default false;

-- ── Storage: the recordings bucket ─────────────────────────────────────────

-- Private, 25 MB an object. Audio the recorder and the upload make (WebM,
-- Ogg, MP4/M4A, MP3, WAV, and the 16 kHz WAV parts the browser prepares from
-- a larger file), and transcript files (.txt, .vtt, .srt, .docx).
--
-- No storage policy for any signed-in person, on purpose: a browser uploads
-- only through a one-time signed upload URL the server makes for one exact
-- path of a transcript row it checked, and only the server (service role)
-- reads and deletes. A member never lists, opens or removes audio.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'recordings', 'recordings', false, 26214400,
  array[
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/x-m4a',
    'audio/m4a',
    'audio/aac',
    'audio/mpeg',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'video/mp4',
    'video/webm',
    'text/plain',
    'text/vtt',
    'application/x-subrip',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
