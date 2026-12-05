-- CONNECTA appeal-review lifecycle: constrain notice types and avoid duplicate pending appeals per case.
alter table safety_notices drop constraint if exists safety_notices_notice_type_check;
alter table safety_notices
  add constraint safety_notices_notice_type_check
  check (notice_type in ('protective_lock','formal_violation_warning','restoration','appeal_decision'));

create unique index if not exists appeals_one_pending_per_case_idx
  on appeals(moderation_case_id)
  where state in ('open','reviewing');
