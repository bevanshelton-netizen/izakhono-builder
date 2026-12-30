-- EDU-BUILD employer / workplace partner organisation portal.
-- Partner accounts are institutional identities with partner-scoped memberships.
-- Apply only after migrations 001-003 through the controlled IZAKHONO runner.

begin;

alter table edu_build.users drop constraint if exists users_role_check;
alter table edu_build.users add constraint users_role_check check (role in (
  'student','applicant','lecturer','assessor','academic_advisor',
  'admissions_officer','finance_officer','programme_manager',
  'registrar','quality_assurance','workplace_mentor',
  'workplace_partner_admin','workplace_partner_coordinator','administrator'
));

create table if not exists edu_build.workplace_partner_memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  partner_id uuid not null,
  user_id uuid not null,
  partner_role text not null check (partner_role in (
    'partner_admin','placement_coordinator','workplace_mentor'
  )),
  membership_status text not null default 'invited'
    check (membership_status in ('invited','active','suspended','revoked')),
  invited_by uuid not null,
  activated_by uuid,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, partner_id, user_id),
  unique (tenant_id, id),
  foreign key (tenant_id, partner_id)
    references edu_build.workplace_partners (tenant_id, id) on delete restrict,
  foreign key (tenant_id, user_id)
    references edu_build.users (tenant_id, id) on delete restrict,
  foreign key (tenant_id, invited_by)
    references edu_build.users (tenant_id, id) on delete restrict,
  foreign key (tenant_id, activated_by)
    references edu_build.users (tenant_id, id) on delete restrict,
  check (
    (membership_status = 'active' and activated_by is not null and activated_at is not null)
    or (membership_status <> 'active' and activated_at is null)
  )
);

create index if not exists edu_build_partner_memberships_user_idx
  on edu_build.workplace_partner_memberships (tenant_id, user_id, membership_status);
create index if not exists edu_build_partner_memberships_partner_idx
  on edu_build.workplace_partner_memberships (tenant_id, partner_id, membership_status);

create table if not exists edu_build.workplace_partner_invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  partner_id uuid not null,
  invited_email text not null,
  partner_role text not null check (partner_role in (
    'partner_admin','placement_coordinator','workplace_mentor'
  )),
  token_sha256 char(64) not null check (token_sha256 ~ '^[a-f0-9]{64}$'),
  invitation_status text not null default 'pending'
    check (invitation_status in ('pending','accepted','expired','revoked')),
  expires_at timestamptz not null,
  accepted_by uuid,
  accepted_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, token_sha256),
  unique (tenant_id, id),
  foreign key (tenant_id, partner_id)
    references edu_build.workplace_partners (tenant_id, id) on delete restrict,
  foreign key (tenant_id, accepted_by)
    references edu_build.users (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id) on delete restrict,
  check (
    (invitation_status = 'accepted' and accepted_by is not null and accepted_at is not null)
    or (invitation_status <> 'accepted' and accepted_at is null)
  )
);

create index if not exists edu_build_partner_invitations_pending_idx
  on edu_build.workplace_partner_invitations (tenant_id, partner_id, invitation_status, expires_at);

create table if not exists edu_build.workplace_partner_sites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  partner_id uuid not null,
  site_code text not null,
  site_name text not null,
  address_line text,
  locality text,
  province text,
  postal_code text,
  site_status text not null default 'proposed'
    check (site_status in ('proposed','under_review','approved','suspended','closed')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, partner_id, site_code),
  unique (tenant_id, id),
  foreign key (tenant_id, partner_id)
    references edu_build.workplace_partners (tenant_id, id) on delete restrict,
  foreign key (tenant_id, reviewed_by)
    references edu_build.users (tenant_id, id),
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id),
  check (site_status <> 'approved' or (reviewed_by is not null and reviewed_at is not null))
);

alter table edu_build.workplace_placements
  add column if not exists partner_site_id uuid;

do $edu$
begin
  if not exists (select 1 from pg_constraint where conname = 'workplace_placements_partner_site_fk') then
    alter table edu_build.workplace_placements
      add constraint workplace_placements_partner_site_fk
      foreign key (tenant_id, partner_site_id)
      references edu_build.workplace_partner_sites (tenant_id, id);
  end if;
end;
$edu$;

create or replace function edu_build.validate_workplace_partner_membership()
returns trigger language plpgsql as $edu$
declare
  target_role text;
  target_status text;
  partner_state text;
  inviter_role text;
  activator_role text;
begin
  select role, account_status into target_role, target_status
  from edu_build.users where tenant_id = new.tenant_id and id = new.user_id;
  if not found or target_status <> 'active' then
    raise exception 'Partner membership requires an active institutional identity.';
  end if;
  if (new.partner_role = 'partner_admin' and target_role <> 'workplace_partner_admin')
     or (new.partner_role = 'placement_coordinator' and target_role <> 'workplace_partner_coordinator')
     or (new.partner_role = 'workplace_mentor' and target_role <> 'workplace_mentor') then
    raise exception 'Partner membership role does not match the institutional account role.';
  end if;
  select partner_status into partner_state from edu_build.workplace_partners
  where tenant_id = new.tenant_id and id = new.partner_id;
  if not found then
    raise exception 'Workplace partner was not found.';
  end if;

  select role into inviter_role from edu_build.users
  where tenant_id = new.tenant_id and id = new.invited_by and account_status = 'active';
  if not found then
    raise exception 'Partner membership invitation requires an active inviter.';
  end if;
  if inviter_role = 'workplace_partner_admin' and not exists (
    select 1 from edu_build.workplace_partner_memberships m
    where m.tenant_id = new.tenant_id and m.partner_id = new.partner_id
      and m.user_id = new.invited_by and m.partner_role = 'partner_admin'
      and m.membership_status = 'active'
  ) then
    raise exception 'Only an active administrator of this partner may invite partner users.';
  end if;
  if inviter_role not in ('administrator','programme_manager','quality_assurance','workplace_partner_admin') then
    raise exception 'Partner membership invitation requires authorised institutional staff or this partner administrator.';
  end if;

  if new.membership_status = 'active' then
    if partner_state <> 'approved' then
      raise exception 'Only an approved workplace partner may activate partner users.';
    end if;
    if new.activated_by is null or new.activated_at is null then
      raise exception 'Active partner membership requires an institutional activation record.';
    end if;
    select role into activator_role from edu_build.users
    where tenant_id = new.tenant_id and id = new.activated_by and account_status = 'active';
    if not found or activator_role not in ('administrator','programme_manager','quality_assurance') then
      raise exception 'Partner membership activation requires authorised institutional staff.';
    end if;
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_partner_membership_guard on edu_build.workplace_partner_memberships;
create trigger edu_build_partner_membership_guard
before insert or update of partner_id, user_id, partner_role, membership_status, activated_by, activated_at
on edu_build.workplace_partner_memberships
for each row execute function edu_build.validate_workplace_partner_membership();

create or replace function edu_build.validate_workplace_partner_site()
returns trigger language plpgsql as $edu$
declare partner_state text;
begin
  select partner_status into partner_state from edu_build.workplace_partners
  where tenant_id = new.tenant_id and id = new.partner_id;
  if not found or partner_state <> 'approved' then
    raise exception 'Partner sites may only be registered by an approved workplace partner.';
  end if;
  if new.site_status = 'approved' then
    if new.reviewed_by is null or new.reviewed_at is null then
      raise exception 'A partner site requires institutional review before approval.';
    end if;
    if not exists (select 1 from edu_build.users u where u.tenant_id = new.tenant_id and u.id = new.reviewed_by and u.role in ('administrator','programme_manager','quality_assurance') and u.account_status = 'active') then
      raise exception 'Only authorised institutional staff may approve a partner site.';
    end if;
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_partner_site_guard on edu_build.workplace_partner_sites;
create trigger edu_build_partner_site_guard
before insert or update of partner_id, site_status, reviewed_by, reviewed_at
on edu_build.workplace_partner_sites
for each row execute function edu_build.validate_workplace_partner_site();

create or replace function edu_build.validate_workplace_placement_site()
returns trigger language plpgsql as $edu$
declare site_partner uuid; site_state text;
begin
  if new.partner_site_id is null then return new; end if;
  select partner_id, site_status into site_partner, site_state
  from edu_build.workplace_partner_sites
  where tenant_id = new.tenant_id and id = new.partner_site_id;
  if not found or site_partner <> new.partner_id or site_state <> 'approved' then
    raise exception 'Placement site must be an institution-approved site belonging to the selected partner.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_placement_site_guard on edu_build.workplace_placements;
create trigger edu_build_placement_site_guard
before insert or update of partner_id, partner_site_id
on edu_build.workplace_placements
for each row execute function edu_build.validate_workplace_placement_site();

-- External partner users see only records for their own partner. Institutional
-- staff continue to use tenant scope plus their explicit application permissions.
create or replace function edu_build.current_user_is_partner_account()
returns boolean language sql stable security invoker as $edu$
  select exists (
    select 1 from edu_build.users u
    where u.tenant_id = edu_build.current_tenant_id()
      and u.id = edu_build.current_user_id()
      and u.role in ('workplace_partner_admin','workplace_partner_coordinator','workplace_mentor')
      and u.account_status = 'active'
  )
$edu$;

do $edu$
declare table_name text;
begin
  foreach table_name in array array[
    'workplace_partner_memberships','workplace_partner_invitations','workplace_partner_sites'
  ]
  loop
    execute format('alter table edu_build.%I enable row level security', table_name);
    execute format('alter table edu_build.%I force row level security', table_name);
    execute format('drop policy if exists tenant_isolation on edu_build.%I', table_name);
    execute format(
      'create policy tenant_isolation on edu_build.%I using (tenant_id = edu_build.current_tenant_id()) with check (tenant_id = edu_build.current_tenant_id())',
      table_name
    );
  end loop;
end;
$edu$;


create or replace function edu_build.validate_workplace_placement()
returns trigger language plpgsql as $edu$
declare enrolled_student uuid; partner_state text; mentor_role text; mentor_state text;
begin
  select student_id into enrolled_student
  from edu_build.enrolments
  where tenant_id = new.tenant_id and id = new.enrolment_id;
  if not found or enrolled_student <> new.student_id then
    raise exception 'Workplace placement enrolment must belong to the same student.';
  end if;
  select partner_status into partner_state
  from edu_build.workplace_partners
  where tenant_id = new.tenant_id and id = new.partner_id;
  if not found then raise exception 'Workplace partner was not found.'; end if;
  if new.placement_status in ('approved','active','completed') and partner_state <> 'approved' then
    raise exception 'Only an approved workplace partner may host an approved placement.';
  end if;
  if new.placement_status in ('active','completed') and new.mentor_user_id is null then
    raise exception 'Active workplace placements require an assigned mentor.';
  end if;
  if new.mentor_user_id is not null then
    select role, account_status into mentor_role, mentor_state
    from edu_build.users
    where tenant_id = new.tenant_id and id = new.mentor_user_id;
    if not found or mentor_role <> 'workplace_mentor' or mentor_state <> 'active' then
      raise exception 'Placement mentor must be an active workplace mentor account.';
    end if;
    if not exists (
      select 1 from edu_build.workplace_partner_memberships m
      where m.tenant_id = new.tenant_id and m.partner_id = new.partner_id
        and m.user_id = new.mentor_user_id and m.partner_role = 'workplace_mentor'
        and m.membership_status = 'active'
    ) then
      raise exception 'Placement mentor must hold an active membership with the selected workplace partner.';
    end if;
  end if;
  return new;
end;
$edu$;


commit;
