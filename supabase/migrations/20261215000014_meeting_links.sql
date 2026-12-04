-- A video link on a meeting, and the firm's default way of meeting.
--
-- meetings.video_link: the address a counselor pasted, or (later) the one a
-- provider made. https only and at most 2,048 characters, so a javascript: or
-- data: address, or a page sent without encryption, is never stored.
-- meetings.video_provider: who made the link. 'manual' is a pasted one;
-- 'google_meet' and 'zoom' are for the providers that come later.
-- meetings.video_external_id: that provider's own id for the meeting, so it
-- can be changed or removed there.
-- firms.default_video_provider: how a new meeting starts. 'none' by default.
--
-- Columns only. apply_changes and save_changes read a table's columns from the
-- catalog, so the meeting columns are written by them as they are. firms is
-- already readable by members and updatable only by an owner. No function is
-- restated and no existing row is changed.

alter table public.meetings
  add column if not exists video_link text,
  add column if not exists video_provider text,
  add column if not exists video_external_id text;

alter table public.meetings drop constraint if exists meetings_video_link_check;
alter table public.meetings add constraint meetings_video_link_check
  check (video_link is null or (char_length(video_link) between 9 and 2048 and video_link like 'https://%' and video_link !~ '[[:space:][:cntrl:]]'));

alter table public.meetings drop constraint if exists meetings_video_provider_check;
alter table public.meetings add constraint meetings_video_provider_check
  check (video_provider is null or video_provider in ('manual', 'google_meet', 'zoom'));

alter table public.meetings drop constraint if exists meetings_video_external_id_check;
alter table public.meetings add constraint meetings_video_external_id_check
  check (video_external_id is null or char_length(video_external_id) between 1 and 255);

comment on column public.meetings.video_link is
  'The meeting''s video link: https only, at most 2048 characters. Shown to the firm''s members only; never put on the student page, in an assistant prompt or tool result, in a log, or in a calendar event.';

alter table public.firms
  add column if not exists default_video_provider text not null default 'none';

alter table public.firms drop constraint if exists firms_default_video_provider_check;
alter table public.firms add constraint firms_default_video_provider_check
  check (default_video_provider in ('none', 'manual', 'google_meet', 'zoom'));
