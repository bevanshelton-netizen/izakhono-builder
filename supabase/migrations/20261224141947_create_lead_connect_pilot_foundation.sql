create schema if not exists lead_connect;
revoke all on schema lead_connect from public, anon, authenticated;
grant usage on schema lead_connect to service_role;

create table if not exists lead_connect.customers (
 id uuid primary key default gen_random_uuid(),
 slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
 display_name text not null, legal_name text,
 customer_status text not null default 'prospect' check (customer_status in ('prospect','pilot','active','suspended','closed')),
 plan_code text not null default 'pilot',
 website_url text not null check (website_url ~ '^https://'),
 application_url text check (application_url is null or application_url ~ '^https://'),
 approved_domains text[] not null default '{}',
 brand_config jsonb not null default '{}'::jsonb, settings jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists lead_connect.customer_memberships (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references lead_connect.customers(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check (role in ('owner','admin','campaign_manager','lead_manager','analyst','viewer')),
 status text not null default 'invited' check (status in ('invited','active','suspended','removed')),
 created_at timestamptz not null default now(), unique(customer_id,user_id)
);
create table if not exists lead_connect.locations (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references lead_connect.customers(id) on delete cascade,
 code text not null, name text not null, region text, public_address text, contact_phone text, contact_email text, course_summary text,
 operational_status text not null default 'unconfirmed' check (operational_status in ('unconfirmed','active','inactive')),
 verification_status text not null default 'unverified' check (verification_status in ('unverified','verified','rejected')),
 verified_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(customer_id,code)
);
create table if not exists lead_connect.campaigns (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references lead_connect.customers(id) on delete cascade,
 location_id uuid references lead_connect.locations(id) on delete set null,
 slug text not null, name text not null,
 campaign_type text not null default 'advertising' check (campaign_type in ('advertising','referral','partner','organic')),
 channel text not null default 'qr', destination_url text not null check (destination_url ~ '^https://'),
 utm_source text, utm_medium text, utm_campaign text, utm_content text,
 status text not null default 'draft' check (status in ('draft','active','paused','archived')),
 starts_at timestamptz, ends_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(customer_id,slug)
);
create table if not exists lead_connect.qr_codes (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references lead_connect.customers(id) on delete cascade,
 campaign_id uuid not null references lead_connect.campaigns(id) on delete cascade,
 location_id uuid references lead_connect.locations(id) on delete set null,
 code text not null unique check (code ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
 label text not null, qr_purpose text not null default 'advertisement' check (qr_purpose = 'advertisement'),
 destination_url text not null check (destination_url ~ '^https://'),
 status text not null default 'draft' check (status in ('draft','active','paused','retired')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists lead_connect.scan_events (
 id bigint generated always as identity primary key,
 customer_id uuid not null references lead_connect.customers(id) on delete cascade,
 campaign_id uuid not null references lead_connect.campaigns(id) on delete cascade,
 qr_code_id uuid not null references lead_connect.qr_codes(id) on delete cascade,
 scanned_at timestamptz not null default now(), referrer_host text,
 device_category text check (device_category is null or device_category in ('mobile','tablet','desktop','other')),
 metadata jsonb not null default '{}'::jsonb
);
create table if not exists lead_connect.leads (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references lead_connect.customers(id) on delete cascade,
 location_id uuid references lead_connect.locations(id) on delete set null,
 campaign_id uuid references lead_connect.campaigns(id) on delete set null,
 qr_code_id uuid references lead_connect.qr_codes(id) on delete set null,
 external_submission_ref text, contact_ref text,
 lead_status text not null default 'new' check (lead_status in ('new','awaiting_contact','contacted','qualified','application_started','application_submitted','admitted','registered','not_qualified','withdrawn','duplicate','closed')),
 consent_status text not null default 'unknown' check (consent_status in ('unknown','pending','granted','withdrawn','not_required')),
 received_at timestamptz not null default now(), created_at timestamptz not null default now(),
 unique(customer_id,external_submission_ref)
);
create table if not exists lead_connect.lead_status_events (
 id bigint generated always as identity primary key,
 customer_id uuid not null references lead_connect.customers(id) on delete cascade,
 lead_id uuid not null references lead_connect.leads(id) on delete cascade,
 from_status text, to_status text not null, changed_by uuid references auth.users(id) on delete set null,
 note text, created_at timestamptz not null default now()
);
create table if not exists lead_connect.audit_events (
 id bigint generated always as identity primary key,
 customer_id uuid references lead_connect.customers(id) on delete set null,
 actor_user_id uuid references auth.users(id) on delete set null,
 action text not null, resource_type text, resource_id text, metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
do $$
declare t text;
begin
 foreach t in array array['customers','customer_memberships','locations','campaigns','qr_codes','scan_events','leads','lead_status_events','audit_events'] loop
  execute format('alter table lead_connect.%I enable row level security',t);
  execute format('revoke all on table lead_connect.%I from public, anon, authenticated',t);
  execute format('grant all on table lead_connect.%I to service_role',t);
 end loop;
end $$;
grant usage, select on all sequences in schema lead_connect to service_role;
insert into lead_connect.customers
 (slug,display_name,legal_name,customer_status,plan_code,website_url,application_url,approved_domains,brand_config,settings)
values
 ('edu-build-shelton','EDU-BUILD Institute Shelton Campuses','EDU-BUILD Institute Shelton Campuses','pilot','pilot',
  'https://edubuildshelton.org.za/','https://edubuildshelton.org.za/form/',array['edubuildshelton.org.za'],
  jsonb_build_object('brand_source','official_website','logo_source','official_website','colour_source','official_website'),
  jsonb_build_object('pilot_role','founding_pilot_customer','qr_strategy','advertising_to_official_application_form','student_data_storage','external_form_until_integration_approved'))
on conflict (slug) do update set display_name=excluded.display_name,website_url=excluded.website_url,application_url=excluded.application_url,approved_domains=excluded.approved_domains,updated_at=now();
insert into lead_connect.campaigns
 (customer_id,slug,name,campaign_type,channel,destination_url,utm_source,utm_medium,utm_campaign,utm_content,status)
select id,'edu-build-pilot-main','EDU-BUILD Founding Pilot — Main Recruitment','advertising','qr',
 'https://edubuildshelton.org.za/form/?utm_source=qr&utm_medium=campus_advert&utm_campaign=edu_build_pilot&utm_content=main_institute',
 'qr','campus_advert','edu_build_pilot','main_institute','draft'
from lead_connect.customers where slug='edu-build-shelton'
on conflict (customer_id,slug) do update set destination_url=excluded.destination_url,status='draft',updated_at=now();
insert into lead_connect.qr_codes (customer_id,campaign_id,code,label,qr_purpose,destination_url,status)
select c.id,p.id,'edu-build-main','EDU-BUILD Main Institute Recruitment','advertisement',p.destination_url,'draft'
from lead_connect.customers c join lead_connect.campaigns p on p.customer_id=c.id and p.slug='edu-build-pilot-main'
where c.slug='edu-build-shelton'
on conflict (code) do update set campaign_id=excluded.campaign_id,destination_url=excluded.destination_url,status='draft',updated_at=now();


-- Reproducible pilot seed: preserve the verified main campaign as active,
-- while all campus campaigns remain drafts until each campus is verified.
update lead_connect.campaigns
set status='active', updated_at=now()
where customer_id=(select id from lead_connect.customers where slug='edu-build-shelton')
  and slug='edu-build-pilot-main';
update lead_connect.qr_codes
set status='active', updated_at=now()
where customer_id=(select id from lead_connect.customers where slug='edu-build-shelton')
  and code='edu-build-main';

with pilot_locations(code,name) as (
 values
 ('bluff','Bluff'),
 ('buffalo-flats','Buffalo Flats'),
 ('butterworth','Butterworth'),
 ('cradock','Cradock'),
 ('dimbaza','Dimbaza'),
 ('gqeberha','Gqeberha'),
 ('graaff-reinet','Graaff-Reinet'),
 ('humansdorp','Humansdorp'),
 ('kimberley','Kimberley'),
 ('king-williams-town','King William''s Town'),
 ('krugersdorp','Krugersdorp'),
 ('mdantsane','Mdantsane'),
 ('mthatha','Mthatha'),
 ('roodepoort','Roodepoort'),
 ('sherwood','Sherwood'),
 ('sunnyridge','Sunnyridge'),
 ('upington','Upington')
)
insert into lead_connect.locations(customer_id,code,name,operational_status,verification_status)
select c.id,p.code,p.name,'unconfirmed','unverified'
from lead_connect.customers c cross join pilot_locations p
where c.slug='edu-build-shelton'
on conflict(customer_id,code) do update
set name=excluded.name,updated_at=now();

with pilot_locations(code,name) as (
 values
 ('bluff','Bluff'),
 ('buffalo-flats','Buffalo Flats'),
 ('butterworth','Butterworth'),
 ('cradock','Cradock'),
 ('dimbaza','Dimbaza'),
 ('gqeberha','Gqeberha'),
 ('graaff-reinet','Graaff-Reinet'),
 ('humansdorp','Humansdorp'),
 ('kimberley','Kimberley'),
 ('king-williams-town','King William''s Town'),
 ('krugersdorp','Krugersdorp'),
 ('mdantsane','Mdantsane'),
 ('mthatha','Mthatha'),
 ('roodepoort','Roodepoort'),
 ('sherwood','Sherwood'),
 ('sunnyridge','Sunnyridge'),
 ('upington','Upington')
)
insert into lead_connect.campaigns(
 customer_id,location_id,slug,name,campaign_type,channel,destination_url,
 utm_source,utm_medium,utm_campaign,utm_content,status
)
select c.id,l.id,'campus-'||l.code,'EDU-BUILD '||l.name||' Recruitment',
 'advertising','qr',
 'https://edubuildshelton.org.za/form/?utm_source=qr&utm_medium=campus_advert&utm_campaign=edu_build_pilot&utm_content='||replace(l.code,'-','_'),
 'qr','campus_advert','edu_build_pilot',replace(l.code,'-','_'),'draft'
from lead_connect.customers c
join lead_connect.locations l on l.customer_id=c.id
where c.slug='edu-build-shelton'
  and l.code in (
   'bluff','buffalo-flats','butterworth','cradock','dimbaza','gqeberha',
   'graaff-reinet','humansdorp','kimberley','king-williams-town','krugersdorp',
   'mdantsane','mthatha','roodepoort','sherwood','sunnyridge','upington'
  )
on conflict(customer_id,slug) do update
set location_id=excluded.location_id,name=excluded.name,destination_url=excluded.destination_url,
    utm_source=excluded.utm_source,utm_medium=excluded.utm_medium,
    utm_campaign=excluded.utm_campaign,utm_content=excluded.utm_content,
    status='draft',updated_at=now();

insert into lead_connect.qr_codes(customer_id,campaign_id,location_id,code,label,qr_purpose,destination_url,status)
select c.id,p.id,l.id,'edu-build-'||l.code,'EDU-BUILD '||l.name||' Recruitment Advertisement',
 'advertisement',p.destination_url,'draft'
from lead_connect.customers c
join lead_connect.locations l on l.customer_id=c.id
join lead_connect.campaigns p on p.customer_id=c.id and p.location_id=l.id and p.slug='campus-'||l.code
where c.slug='edu-build-shelton'
on conflict(code) do update
set campaign_id=excluded.campaign_id,location_id=excluded.location_id,
    label=excluded.label,destination_url=excluded.destination_url,status='draft',updated_at=now();
