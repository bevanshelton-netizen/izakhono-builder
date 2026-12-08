-- LEGACY VOICE secure data model — DESIGN DRAFT ONLY.
-- DO NOT APPLY to IZAKHONO WebStart or any shared production database.
-- Intended for a dedicated LEGACY VOICE Supabase project after owner approval.
-- Access model: private schema; no direct anon/authenticated table access.
-- All user-facing operations must pass through authenticated server-side functions
-- that verify the JWT user and enforce owner/recipient permissions.

begin;

create schema if not exists legacy_voice;
revoke all on schema legacy_voice from public, anon, authenticated;
grant usage on schema legacy_voice to service_role;

create type legacy_voice.member_state as enum ('active','restricted','closed');
create type legacy_voice.story_kind as enum ('voice_story','written_memory','video_message','photo_memory');
create type legacy_voice.story_visibility as enum ('private','selected_family');
create type legacy_voice.media_kind as enum ('audio','video','image','document');
create type legacy_voice.media_state as enum ('pending','quarantined','available','rejected','deleted');
create type legacy_voice.family_role as enum ('viewer','contributor','guardian');
create type legacy_voice.invitation_state as enum ('pending','accepted','revoked','expired');
create type legacy_voice.message_state as enum ('draft','scheduled','held_for_review','sent','cancelled','failed');
create type legacy_voice.consent_kind as enum ('family_sharing','voice_cloning','likeness_generation','ai_legacy_conversations','posthumous_access','research_analytics');
create type legacy_voice.ai_answer_state as enum ('supported','insufficient_source','refused','error');
create type legacy_voice.family_person_kind as enum ('adult_member','child_profile','deceased_relative','historical_person');
create type legacy_voice.family_profile_visibility as enum ('private','approved_family');
create type legacy_voice.relationship_verification as enum ('unverified','member_confirmed','disputed');
create type legacy_voice.family_event_visibility as enum ('private','approved_family');

create function legacy_voice.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table legacy_voice.members (
  user_id uuid primary key references auth.users(id) on delete restrict,
  display_name text,
  preferred_locale text not null default 'en-ZA',
  timezone text not null default 'Africa/Johannesburg',
  state legacy_voice.member_state not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint members_display_name_length check (display_name is null or char_length(display_name) between 1 and 120)
);

create table legacy_voice.consent_events (
  id uuid primary key default gen_random_uuid(),
  member_user_id uuid not null references auth.users(id) on delete restrict,
  consent_type legacy_voice.consent_kind not null,
  granted boolean not null,
  consent_version text not null,
  purpose text not null,
  scope jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  capture_method text not null,
  evidence_ref text,
  created_at timestamptz not null default now(),
  constraint consent_purpose_length check (char_length(purpose) between 3 and 500),
  constraint consent_scope_object check (jsonb_typeof(scope) = 'object')
);
create index consent_events_member_type_time_idx on legacy_voice.consent_events(member_user_id, consent_type, captured_at desc);

create table legacy_voice.stories (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  title text not null,
  story_type legacy_voice.story_kind not null,
  body_text text,
  transcript_text text,
  visibility legacy_voice.story_visibility not null default 'private',
  source_provenance text not null default 'member_authored',
  status text not null default 'draft' check (status in ('draft','ready','archived','deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stories_title_length check (char_length(title) between 1 and 180)
);
create index stories_owner_created_idx on legacy_voice.stories(owner_user_id, created_at desc);

create table legacy_voice.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  story_id uuid references legacy_voice.stories(id) on delete set null,
  media_type legacy_voice.media_kind not null,
  bucket_name text not null default 'legacy-voice-private',
  object_key text not null unique,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0),
  sha256_hex text,
  state legacy_voice.media_state not null default 'pending',
  source_label text not null check (source_label in ('original_member_upload','member_recording','approved_derivative')),
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint media_object_key_not_absolute check (object_key !~ '^/')
);
create index media_assets_owner_idx on legacy_voice.media_assets(owner_user_id, created_at desc);

-- Family heritage records are descriptive storytelling aids, not legal proof of identity,
-- parentage, inheritance or entitlement. Relationship labels remain family-defined.
create table legacy_voice.family_groups (
  id uuid primary key default gen_random_uuid(),
  created_by_user_id uuid not null references auth.users(id) on delete restrict,
  group_name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint family_group_name_length check (char_length(group_name) between 1 and 140)
);
create index family_groups_creator_idx on legacy_voice.family_groups(created_by_user_id, created_at desc);

create table legacy_voice.family_people (
  id uuid primary key default gen_random_uuid(),
  family_group_id uuid not null references legacy_voice.family_groups(id) on delete restrict,
  created_by_user_id uuid not null references auth.users(id) on delete restrict,
  linked_user_id uuid references auth.users(id) on delete restrict,
  display_name text not null,
  family_person_type legacy_voice.family_person_kind not null default 'historical_person',
  relationship_note text,
  profile_visibility legacy_voice.family_profile_visibility not null default 'private',
  birth_year smallint,
  death_year smallint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint family_person_name_length check (char_length(display_name) between 1 and 140),
  constraint family_person_years_valid check (
    (birth_year is null or birth_year between 1000 and 2200) and
    (death_year is null or death_year between 1000 and 2200) and
    (birth_year is null or death_year is null or death_year >= birth_year)
  ),
  constraint family_person_link_kind check (
    linked_user_id is null or family_person_type = 'adult_member'
  )
);
create index family_people_group_idx on legacy_voice.family_people(family_group_id, created_at);
create index family_people_linked_user_idx on legacy_voice.family_people(linked_user_id) where linked_user_id is not null;

create table legacy_voice.family_group_members (
  id uuid primary key default gen_random_uuid(),
  family_group_id uuid not null references legacy_voice.family_groups(id) on delete restrict,
  member_user_id uuid not null references auth.users(id) on delete restrict,
  role legacy_voice.family_role not null default 'viewer',
  state text not null default 'invited' check (state in ('invited','active','suspended','removed')),
  added_by_user_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  removed_at timestamptz,
  unique (family_group_id, member_user_id)
);
create index family_group_members_user_idx on legacy_voice.family_group_members(member_user_id, state);

create table legacy_voice.family_relationships (
  id uuid primary key default gen_random_uuid(),
  family_group_id uuid not null references legacy_voice.family_groups(id) on delete restrict,
  from_person_id uuid not null references legacy_voice.family_people(id) on delete restrict,
  to_person_id uuid not null references legacy_voice.family_people(id) on delete restrict,
  relationship_label text not null,
  verification_state legacy_voice.relationship_verification not null default 'unverified',
  created_by_user_id uuid not null references auth.users(id) on delete restrict,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint family_relationship_not_self check (from_person_id <> to_person_id),
  constraint family_relationship_label_length check (char_length(relationship_label) between 1 and 80)
);
create index family_relationships_group_idx on legacy_voice.family_relationships(family_group_id);
create index family_relationships_from_idx on legacy_voice.family_relationships(from_person_id);
create index family_relationships_to_idx on legacy_voice.family_relationships(to_person_id);

create table legacy_voice.family_timeline_events (
  id uuid primary key default gen_random_uuid(),
  family_group_id uuid not null references legacy_voice.family_groups(id) on delete restrict,
  created_by_user_id uuid not null references auth.users(id) on delete restrict,
  title text not null,
  description text,
  event_date date,
  place_label text,
  visibility legacy_voice.family_event_visibility not null default 'private',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint family_event_title_length check (char_length(title) between 1 and 180)
);
create index family_timeline_group_date_idx on legacy_voice.family_timeline_events(family_group_id, event_date);

create table legacy_voice.story_people (
  story_id uuid not null references legacy_voice.stories(id) on delete restrict,
  person_id uuid not null references legacy_voice.family_people(id) on delete restrict,
  contributor_user_id uuid not null references auth.users(id) on delete restrict,
  person_role_label text,
  created_at timestamptz not null default now(),
  primary key (story_id, person_id),
  constraint story_person_role_length check (person_role_label is null or char_length(person_role_label) <= 80)
);
create index story_people_person_idx on legacy_voice.story_people(person_id);

create table legacy_voice.family_invitations (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  invitee_email_ciphertext text not null,
  invite_token_hash text not null unique,
  role legacy_voice.family_role not null default 'viewer',
  state legacy_voice.invitation_state not null default 'pending',
  expires_at timestamptz not null,
  accepted_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz
);
create index family_invites_owner_state_idx on legacy_voice.family_invitations(owner_user_id, state);

create table legacy_voice.family_access_grants (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  grantee_user_id uuid not null references auth.users(id) on delete restrict,
  resource_type text not null check (resource_type in ('all_shared','story','media_asset','message')),
  resource_id uuid,
  permissions jsonb not null default '{"read":true}'::jsonb,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint family_grant_not_self check (owner_user_id <> grantee_user_id),
  constraint family_permissions_object check (jsonb_typeof(permissions) = 'object')
);
create index family_grants_owner_idx on legacy_voice.family_access_grants(owner_user_id, revoked_at);
create index family_grants_grantee_idx on legacy_voice.family_access_grants(grantee_user_id, revoked_at);

create table legacy_voice.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  recipient_user_id uuid references auth.users(id) on delete set null,
  recipient_contact_ciphertext text,
  title text not null,
  message_text text,
  media_asset_id uuid references legacy_voice.media_assets(id) on delete set null,
  occasion text not null,
  scheduled_for timestamptz not null,
  timezone text not null,
  state legacy_voice.message_state not null default 'draft',
  delivery_attempts integer not null default 0 check (delivery_attempts >= 0),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scheduled_message_recipient check (recipient_user_id is not null or recipient_contact_ciphertext is not null)
);
create index scheduled_messages_due_idx on legacy_voice.scheduled_messages(state, scheduled_for) where state = 'scheduled';

create table legacy_voice.guardianships (
  id uuid primary key default gen_random_uuid(),
  member_user_id uuid not null references auth.users(id) on delete restrict,
  guardian_user_id uuid references auth.users(id) on delete restrict,
  guardian_contact_ciphertext text,
  authority_scope jsonb not null default '{}'::jsonb,
  state text not null default 'pending' check (state in ('pending','accepted','revoked','verification_required','active')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guardianship_contact check (guardian_user_id is not null or guardian_contact_ciphertext is not null),
  constraint guardianship_scope_object check (jsonb_typeof(authority_scope) = 'object')
);

create table legacy_voice.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  member_user_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create table legacy_voice.ai_responses (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references legacy_voice.ai_conversations(id) on delete restrict,
  member_user_id uuid not null references auth.users(id) on delete restrict,
  prompt_text text not null,
  response_text text not null,
  answer_state legacy_voice.ai_answer_state not null,
  source_story_ids uuid[] not null default '{}',
  source_media_ids uuid[] not null default '{}',
  model_identifier text not null,
  generated_at timestamptz not null default now(),
  ai_disclosure text not null default 'AI-generated response based on approved legacy materials.',
  constraint ai_disclosure_required check (char_length(ai_disclosure) >= 20)
);
create index ai_responses_member_time_idx on legacy_voice.ai_responses(member_user_id, generated_at desc);

create table legacy_voice.audit_events (
  id bigint generated always as identity primary key,
  actor_user_id uuid,
  subject_user_id uuid,
  event_type text not null,
  object_type text,
  object_id uuid,
  outcome text not null check (outcome in ('allowed','denied','pending','completed','failed')),
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  constraint audit_metadata_object check (jsonb_typeof(metadata) = 'object')
);
create index audit_subject_time_idx on legacy_voice.audit_events(subject_user_id, occurred_at desc);
create index audit_type_time_idx on legacy_voice.audit_events(event_type, occurred_at desc);

-- RLS is enabled on every application table. No client policies are granted:
-- browser/mobile clients must not access these tables directly in v1.
do $$
declare t record;
begin
  for t in
    select tablename from pg_tables where schemaname = 'legacy_voice'
  loop
    execute format('alter table legacy_voice.%I enable row level security', t.tablename);
    execute format('revoke all on table legacy_voice.%I from public, anon, authenticated', t.tablename);
    execute format('grant all on table legacy_voice.%I to service_role', t.tablename);
  end loop;
end $$;

grant usage, select on all sequences in schema legacy_voice to service_role;
revoke all on all sequences in schema legacy_voice from public, anon, authenticated;
revoke all on all functions in schema legacy_voice from public, anon, authenticated;
grant execute on function legacy_voice.set_updated_at() to service_role;

create trigger members_updated_at before update on legacy_voice.members
for each row execute function legacy_voice.set_updated_at();
create trigger stories_updated_at before update on legacy_voice.stories
for each row execute function legacy_voice.set_updated_at();
create trigger scheduled_messages_updated_at before update on legacy_voice.scheduled_messages
for each row execute function legacy_voice.set_updated_at();
create trigger guardianships_updated_at before update on legacy_voice.guardianships
for each row execute function legacy_voice.set_updated_at();
create trigger family_groups_updated_at before update on legacy_voice.family_groups
for each row execute function legacy_voice.set_updated_at();
create trigger family_people_updated_at before update on legacy_voice.family_people
for each row execute function legacy_voice.set_updated_at();
create trigger family_relationships_updated_at before update on legacy_voice.family_relationships
for each row execute function legacy_voice.set_updated_at();
create trigger family_timeline_events_updated_at before update on legacy_voice.family_timeline_events
for each row execute function legacy_voice.set_updated_at();

commit;

-- Additional setup is intentionally separate from this draft:
-- 1) Create a PRIVATE Storage bucket named legacy-voice-private (never public).
-- 2) No anon/authenticated Storage policies; only trusted server-side upload/download
--    using short-lived signed URLs after checking owner + grant + consent.
-- 3) Configure the Data API to expose no legacy_voice schema.
-- 4) Add server-side API functions with JWT verification and explicit per-operation
--    authorization; service_role bypasses RLS and must never be sent to a client.
-- 5) Add immutability trigger/policy for consent_events and audit_events after
--    retention, correction and erasure rules are formally approved.
-- 6) Confirm deletion/export/legal-hold behavior before production.
