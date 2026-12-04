-- A stored file's path belongs to its own row.
--
-- Every stored file lives at {firm_id}/{student_id or _}/{document_id}/{name}
-- (storagePathFor in shared/files.ts), and the storage policies read the firm
-- and the document from the first and third parts of that path. From here the
-- database also refuses a documents row whose storage_path names another firm
-- or another document, on insert and on update, so no row can point at an
-- object that is not its own.
--
-- The constraint is added "not valid" and then validated. If any existing row
-- breaks it, validating fails and the whole migration fails with it: nothing is
-- skipped and no row is changed. Run the pre-check first; it should list no rows.

alter table public.documents
  add constraint documents_storage_path_is_own check (
    storage_path is null
    or (
      storage_path ~ '^[0-9a-f-]{36}/([0-9a-f-]{36}|_)/[0-9a-f-]{36}/[^/]+$'
      and split_part(storage_path, '/', 1) = firm_id::text
      and split_part(storage_path, '/', 3) = id::text
    )
  ) not valid;

alter table public.documents validate constraint documents_storage_path_is_own;

-- A stored file left behind is removed later.
--
-- Deleting a documents row (one file, a student's files by cascade, or the
-- caseload through apply_changes) removes the row only. The server's own delete
-- removes each object first, but a row deleted any other way used to leave its
-- object in storage, unreadable (the storage policies need the row) and never
-- removed. From here each deleted row's path is noted in stored_files_to_remove,
-- and the server removes those objects the next time a member's browser loads
-- documents (settleFiles in server/documentSorting.ts), then forgets the note.
--
-- Only the server reads or writes this table: no member policy, no grant to
-- anon or authenticated. It has no foreign key to firms, so a note outlives the
-- firm's own rows; it holds a path and nothing else about the file.

create table public.stored_files_to_remove (
  id bigserial primary key,
  firm_id uuid not null,
  path text not null check (split_part(path, '/', 1) = firm_id::text),
  noted_at timestamptz not null default now()
);

create index stored_files_to_remove_firm on public.stored_files_to_remove (firm_id, id);

alter table public.stored_files_to_remove enable row level security;
revoke all on table public.stored_files_to_remove from public, anon, authenticated;
grant select, insert, delete on table public.stored_files_to_remove to service_role;
grant usage on sequence public.stored_files_to_remove_id_seq to service_role;
revoke all on sequence public.stored_files_to_remove_id_seq from public, anon, authenticated;

create function public.note_stored_file_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.stored_files_to_remove (firm_id, path) values (old.firm_id, old.storage_path);
  return old;
end;
$$;

revoke execute on function public.note_stored_file_removal() from public, anon, authenticated;

create trigger documents_note_stored_file_removal
  after delete on public.documents
  for each row
  when (old.storage_path is not null)
  execute function public.note_stored_file_removal();
