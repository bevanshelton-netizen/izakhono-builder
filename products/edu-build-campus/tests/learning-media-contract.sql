-- EDU-BUILD private learning media metadata and access-policy contracts.
-- Run after migrations 001-006 in a disposable PostgreSQL database.
\set ON_ERROR_STOP on

do $$
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='edu_build' and c.relname='assessment_submission_attachments'
      and c.relrowsecurity and c.relforcerowsecurity
  ) then raise exception 'assessment attachment table must enforce row-level security'; end if;
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='edu_build' and c.relname='lesson_media_assets'
      and c.relrowsecurity and c.relforcerowsecurity
  ) then raise exception 'lesson media table must enforce row-level security'; end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='edu_build' and c.relname='assessment_submission_attachments'
      and t.tgname='edu_build_assessment_attachment_guard' and not t.tgisinternal
  ) then raise exception 'assessment attachment ownership/deadline trigger is required'; end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='edu_build' and c.relname='lesson_media_assets'
      and t.tgname='edu_build_lesson_media_guard' and not t.tgisinternal
  ) then raise exception 'lesson media uploader/lesson-state trigger is required'; end if;
  if not exists (
    select 1 from pg_constraint
    where conname='assessment_submission_attachments_sha256_check'
  ) then raise exception 'assessment attachment checksum constraint is required'; end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='edu_build' and c.relname='assessment_submission_attachments'
      and t.tgname='edu_build_assessment_attachment_immutable' and not t.tgisinternal
  ) then raise exception 'assessment attachment metadata immutability trigger is required'; end if;
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='edu_build' and c.relname='lesson_media_assets'
      and t.tgname='edu_build_lesson_media_immutable' and not t.tgisinternal
  ) then raise exception 'lesson media metadata immutability trigger is required'; end if;
end;
$$;

do $$
begin
  if (select count(*) from edu_build.assessment_submission_attachments) <> 0 then
    raise exception 'disposable learning media test database must begin empty';
  end if;
  if (select count(*) from edu_build.lesson_media_assets) <> 0 then
    raise exception 'disposable lesson media test database must begin empty';
  end if;
end;
$$;
