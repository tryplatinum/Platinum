-- The language Platinum writes to one student: weekly texts, rule reminders,
-- meeting notices, template messages and assistant drafts. A parent keeps
-- their own language. The counselor's screens stay in English.
--
-- en, zh-Hans or zh-Hant. Existing rows stay English.
--
-- Named one after the latest version in either list on Dec 4, 2026.
-- Remote (`npx supabase migration list --remote`, project Platinum
-- mjdugsmodpgyvejmqlpv) ends at 20261215000017. Local files in this checkout
-- end at 20261215000015. feat/zoom-connection may take 20261215000018 as well;
-- whichever merges second renames.
--
-- Not pushed.

alter table public.students add column language text not null default 'en'
  check (language in ('en', 'zh-Hans', 'zh-Hant'));
