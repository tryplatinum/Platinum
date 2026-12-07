-- Essay templates: a fourth kind in the firm's Templates library.
--
-- Additive only. The check on templates.kind (20261206000001_templates.sql)
-- allowed three values; it is replaced with the same check and one more
-- value, 'essay'. Nothing else changes: no row is touched, and the table's
-- policies, grants and apply_changes stay as they are, so an essay template
-- is read and written by the same members, under the same row level
-- security, as the other three kinds.
--
-- An essay template's content (shared/templates.ts, essayContent) is a
-- prompt kind, a prompt, a limit and a plan page starter. It never holds
-- essay text.

alter table public.templates drop constraint templates_kind_check;
alter table public.templates add constraint templates_kind_check check (kind in ('task_plan', 'message', 'handout', 'essay'));
