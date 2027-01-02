-- EDU-BUILD partner invitation acceptance and institutional activation.
-- Adds the invited-account state transition; identity verification and email delivery
-- are delegated to the IZAKHONO Registry/FORTRESS and FABRIC notification adapters.

begin;

create unique index if not exists edu_build_partner_invite_pending_email_uq
  on edu_build.workplace_partner_invitations
    (tenant_id, partner_id, lower(invited_email), partner_role)
  where invitation_status = 'pending';

create or replace function edu_build.validate_workplace_partner_membership()
returns trigger language plpgsql as $edu$
declare target_role text; target_status text; partner_state text; inviter_role text; activator_role text;
begin
  select role, account_status into target_role, target_status
  from edu_build.users where tenant_id = new.tenant_id and id = new.user_id;
  if not found or (target_status not in ('active','invited') and new.membership_status <> 'revoked') then
    raise exception 'Partner membership requires an active or invited institutional identity.';
  end if;
  if (new.partner_role = 'partner_admin' and target_role <> 'workplace_partner_admin')
     or (new.partner_role = 'placement_coordinator' and target_role <> 'workplace_partner_coordinator')
     or (new.partner_role = 'workplace_mentor' and target_role <> 'workplace_mentor') then
    raise exception 'Partner membership role does not match the institutional account role.';
  end if;
  if new.membership_status = 'active' and target_status <> 'active' then
    raise exception 'Only an active institutional identity may hold active partner membership.';
  end if;
  select partner_status into partner_state from edu_build.workplace_partners
  where tenant_id = new.tenant_id and id = new.partner_id;
  if not found then raise exception 'Workplace partner was not found.'; end if;

  if tg_op = 'INSERT' then
    select role into inviter_role from edu_build.users
    where tenant_id = new.tenant_id and id = new.invited_by and account_status = 'active';
    if not found then raise exception 'Partner membership invitation requires an active inviter.'; end if;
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
  elsif new.membership_status = 'invited' then
    if new.activated_by is not null or new.activated_at is not null then
      raise exception 'Invited partner membership cannot carry an activation record.';
    end if;
  end if;
  return new;
end;
$edu$;
create or replace function edu_build.validate_workplace_partner_invitation()
returns trigger language plpgsql as $edu$
declare creator_role text; partner_state text; claimant_role text; claimant_email text;
begin
  if tg_op = 'INSERT' then
    select role into creator_role from edu_build.users
    where tenant_id = new.tenant_id and id = new.created_by and account_status = 'active';
    if not found then raise exception 'Partner invitation creator must be an active institutional identity.'; end if;
    if creator_role = 'workplace_partner_admin' and not exists (
      select 1 from edu_build.workplace_partner_memberships m
      where m.tenant_id = new.tenant_id and m.partner_id = new.partner_id
        and m.user_id = new.created_by and m.partner_role = 'partner_admin'
        and m.membership_status = 'active'
    ) then
      raise exception 'Only an active partner administrator may issue partner invitations.';
    end if;
    if creator_role not in ('administrator','programme_manager','quality_assurance','workplace_partner_admin') then
      raise exception 'Partner invitation requires authorised institutional staff or an active partner administrator.';
    end if;
    if creator_role = 'workplace_partner_admin' and new.partner_role = 'partner_admin' then
      raise exception 'Partner administrators cannot grant partner administrator privileges.';
    end if;
    if new.expires_at <= now() then raise exception 'Partner invitation expiry must be in the future.'; end if;
  else
    if new.tenant_id is distinct from old.tenant_id
       or new.partner_id is distinct from old.partner_id
       or new.invited_email is distinct from old.invited_email
       or new.partner_role is distinct from old.partner_role
       or new.token_sha256 is distinct from old.token_sha256
       or new.expires_at is distinct from old.expires_at
       or new.created_by is distinct from old.created_by then
      raise exception 'Partner invitation identity and token fields are immutable.';
    end if;
  end if;
  select partner_status into partner_state from edu_build.workplace_partners
  where tenant_id = new.tenant_id and id = new.partner_id;
  if not found then raise exception 'Workplace partner was not found.'; end if;
  if new.invitation_status = 'accepted' then
    if partner_state <> 'approved' then raise exception 'Only an approved partner may accept invitations.'; end if;
    if new.accepted_by is null or new.accepted_at is null then
      raise exception 'Accepted partner invitation requires a verified identity claim.';
    end if;
    select role,email into claimant_role,claimant_email
    from edu_build.users where tenant_id=new.tenant_id and id=new.accepted_by
      and account_status in ('invited','active');
    if not found or lower(claimant_email) <> lower(new.invited_email) then
      raise exception 'Partner invitation claim identity must match the invited email.';
    end if;
    if (new.partner_role='partner_admin' and claimant_role<>'workplace_partner_admin')
       or (new.partner_role='placement_coordinator' and claimant_role<>'workplace_partner_coordinator')
       or (new.partner_role='workplace_mentor' and claimant_role<>'workplace_mentor') then
      raise exception 'Partner invitation claim role does not match the invited role.';
    end if;
  elsif new.accepted_by is not null or new.accepted_at is not null then
    raise exception 'Unclaimed partner invitation cannot carry an acceptance record.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_partner_invitation_guard on edu_build.workplace_partner_invitations;
create trigger edu_build_partner_invitation_guard
before insert or update on edu_build.workplace_partner_invitations
for each row execute function edu_build.validate_workplace_partner_invitation();

commit;
