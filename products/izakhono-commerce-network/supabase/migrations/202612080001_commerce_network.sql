create schema if not exists commerce;
revoke all on schema commerce from public, anon, authenticated;
grant usage on schema commerce to service_role;

create table if not exists commerce.storefronts (
  id text primary key check (id in ('style','home','beauty','tech','lifestyle')),
  name text not null,
  category text not null,
  primary_domain text not null unique,
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  status text not null default 'setup' check (status in ('setup','catalogue_review','ready_for_test','active','suspended')),
  checkout_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists commerce.suppliers (
  id uuid primary key default gen_random_uuid(),
  supplier_key text not null unique,
  legal_name text not null,
  market text not null check (market in ('ZA','international','both')),
  status text not null default 'candidate' check (status in ('candidate','identity_verified','commercially_approved','api_verified','test_order_passed','active','suspended')),
  api_capabilities jsonb not null default '[]'::jsonb,
  api_base_url text,
  contract_reference text,
  payment_terms text,
  shipping_terms jsonb not null default '{}'::jsonb,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists commerce.products (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references commerce.storefronts(id),
  supplier_id uuid not null references commerce.suppliers(id),
  supplier_sku text not null,
  title text not null,
  description text not null default '',
  image_url text,
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  retail_price_minor bigint not null check (retail_price_minor > 0),
  landed_cost_minor bigint not null check (landed_cost_minor > 0),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  status text not null default 'draft' check (status in ('draft','review','active','paused','retired')),
  sample_order_passed boolean not null default false,
  shipping_verified boolean not null default false,
  returns_verified boolean not null default false,
  cost_checked_at timestamptz,
  stock_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier_id, supplier_sku)
);

create index if not exists commerce_products_store_status_idx on commerce.products(store_id,status);

create table if not exists commerce.leads (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references commerce.storefronts(id),
  email text not null,
  name text,
  consent_at timestamptz not null,
  source text not null default 'storefront',
  created_at timestamptz not null default now(),
  unique (store_id,email)
);

create table if not exists commerce.orders (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references commerce.storefronts(id),
  order_number text not null unique,
  customer_name text not null,
  customer_email text not null,
  customer_phone text,
  shipping_address jsonb not null,
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  shipping_minor bigint not null default 0 check (shipping_minor >= 0),
  total_minor bigint not null check (total_minor > 0),
  payment_provider text not null default 'ikhokha' check (payment_provider = 'ikhokha'),
  payment_status text not null default 'pending' check (payment_status in ('pending','verified','failed','refunded','manual_review')),
  payment_reference text,
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment','paid','supplier_queued','supplier_accepted','dispatched','delivered','cancelled','exception','refunded')),
  idempotency_key text not null unique,
  supplier_order_reference text,
  tracking_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists commerce.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references commerce.orders(id) on delete cascade,
  product_id uuid not null references commerce.products(id),
  supplier_sku text not null,
  title_snapshot text not null,
  quantity integer not null check (quantity > 0 and quantity <= 20),
  unit_price_minor bigint not null check (unit_price_minor > 0),
  unit_cost_minor bigint not null check (unit_cost_minor > 0),
  created_at timestamptz not null default now()
);

create table if not exists commerce.fulfilment_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references commerce.orders(id) on delete cascade,
  supplier_id uuid references commerce.suppliers(id),
  event_type text not null check (event_type in ('queued','accepted','rejected','dispatched','tracking_updated','delivered','exception','cancelled')),
  external_reference text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (order_id,event_type,external_reference)
);

create table if not exists commerce.audit_events (
  id uuid primary key default gen_random_uuid(),
  store_id text references commerce.storefronts(id),
  actor_type text not null check (actor_type in ('system','owner','supplier','customer','payment_provider')),
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['storefronts','suppliers','products','leads','orders','order_items','fulfilment_events','audit_events']
  loop
    execute format('alter table commerce.%I enable row level security', t);
    execute format('revoke all on table commerce.%I from public, anon, authenticated', t);
    execute format('grant all on table commerce.%I to service_role', t);
  end loop;
end $$;

insert into commerce.storefronts (id,name,category,primary_domain)
values
 ('style','IZAKHONO STYLE','Fashion & Accessories','style.izakhono.africa'),
 ('home','IZAKHONO HOME','Home & Living','home.izakhono.africa'),
 ('beauty','IZAKHONO BEAUTY','Beauty & Personal Care','beauty.izakhono.africa'),
 ('tech','IZAKHONO TECH','Electronics & Gadgets','tech.izakhono.africa'),
 ('lifestyle','IZAKHONO LIFESTYLE','Gifts, Travel & Everyday','lifestyle.izakhono.africa')
on conflict (id) do update set name=excluded.name,category=excluded.category,primary_domain=excluded.primary_domain;

comment on schema commerce is 'IZAKHONO five-store commerce network. Private schema; access through audited server-side Edge Functions only.';
comment on table commerce.orders is 'Customer orders. Payment provider is constrained to iKhokha; supplier fulfilment is never released without verified payment.';
