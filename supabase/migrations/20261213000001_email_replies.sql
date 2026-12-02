-- Replies to emails Platinum sent.
--
-- When a counselor turns on "Show replies", the server reads the Gmail
-- conversations Platinum itself started (by the id Gmail gave when the email
-- was sent, and nothing else in the mailbox) and stores what the student or
-- parent wrote back, so it can be shown in that person's thread.
--
--   * outbox.gmail_thread_id      the Gmail conversation an email went out in.
--                                 Written by the server only, after the send.
--   * google_connections.replies_checked_at
--                                 when this counselor's conversations were last
--                                 read, so they are read at most once a minute.
--   * inbound_messages            one row per reply. Members of the firm read
--                                 them (the same rule as the outbox); only the
--                                 service role writes them.
--   * mark_reply_seen(reply)      a member marks a reply in their firm as seen.
--
-- Nothing here sends anything, and nothing here is read by the assistant.

alter table public.outbox
  add column gmail_thread_id text
    check (gmail_thread_id is null or gmail_thread_id ~ '^[0-9a-f]{1,32}$');

alter table public.google_connections add column replies_checked_at timestamptz;

create table public.inbound_messages (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  -- The email this answers.
  outbox_id uuid not null references public.outbox (id) on delete cascade,
  -- The counselor whose mailbox it was read from. Kept when that sign-in is deleted.
  owner_user uuid references auth.users (id) on delete set null,
  channel text not null default 'email' check (channel in ('email')),
  from_address text not null check (char_length(from_address) <= 320),
  from_name text check (from_name is null or char_length(from_name) <= 200),
  -- Plain text only. Whatever the sender wrote: never shown as HTML, never given to a model.
  body text not null check (char_length(body) <= 20000),
  -- How many files came with it. The files themselves are not stored.
  attachments integer not null default 0 check (attachments >= 0),
  received_at timestamptz not null,
  gmail_message_id text not null check (gmail_message_id ~ '^[0-9a-f]{1,32}$'),
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (firm_id, gmail_message_id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade
);

create index inbound_messages_firm_student_idx on public.inbound_messages (firm_id, student_id, received_at);
create index inbound_messages_outbox_idx on public.inbound_messages (outbox_id);

alter table public.inbound_messages enable row level security;

-- Read by members of the firm, as the outbox is. No policy for insert, update
-- or delete: with row level security on, a signed-in person can do none of them.
create policy inbound_messages_select on public.inbound_messages for select to authenticated using (public.is_firm_member(firm_id));

revoke all on table public.inbound_messages from public, anon, authenticated;
grant select on table public.inbound_messages to authenticated;
grant all on table public.inbound_messages to service_role;

-- Marks one reply as seen, for a member of the firm it belongs to. Anything
-- else (another firm's reply, an id that does not exist) changes nothing.
create function public.mark_reply_seen(reply uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.inbound_messages m
  set seen_at = now()
  where m.id = reply and m.seen_at is null and public.is_firm_member(m.firm_id)
$$;

revoke execute on function public.mark_reply_seen(uuid) from public, anon;
grant execute on function public.mark_reply_seen(uuid) to authenticated, service_role;
