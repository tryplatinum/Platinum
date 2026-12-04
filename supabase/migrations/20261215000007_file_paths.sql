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
