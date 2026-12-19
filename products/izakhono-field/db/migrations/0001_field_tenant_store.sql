-- IZAKHONO FIELD tenant-scoped durable store.
-- Access is server-only through the Supabase service role; browser clients receive no table grants.
create table if not exists public.field_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  entity_id text not null,
  platform_id text not null,
  event_id text not null,
  event_type text not null check (event_type in ('customer.created','visit.planned','visit.completed','order.draft')),
  actor_id text,
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  state text not null default 'accepted' check (state = 'accepted'),
  constraint field_events_scope_event_unique unique (tenant_id, entity_id, platform_id, event_id)
);
create index if not exists field_events_scope_received_idx on public.field_events (tenant_id, entity_id, platform_id, received_at desc);
create table if not exists public.field_territories (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  entity_id text not null,
  platform_id text not null,
  name text not null,
  rep_id text not null,
  polygon jsonb not null,
  start_location jsonb,
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists field_territories_scope_name_unique on public.field_territories (tenant_id, entity_id, platform_id, lower(name));
create index if not exists field_territories_scope_active_idx on public.field_territories (tenant_id, entity_id, platform_id, active);
create table if not exists public.field_products (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  entity_id text not null,
  platform_id text not null,
  sku text not null,
  name text not null,
  currency text not null default 'ZAR' check (currency ~ '^[A-Z]{3}$'),
  price_minor bigint not null check (price_minor >= 0),
  stock_on_hand bigint check (stock_on_hand is null or stock_on_hand >= 0),
  active boolean not null default true,
  source text not null default 'manager-maintained',
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists field_products_scope_sku_unique on public.field_products (tenant_id, entity_id, platform_id, lower(sku));
create index if not exists field_products_scope_active_idx on public.field_products (tenant_id, entity_id, platform_id, active);
alter table public.field_events enable row level security;
alter table public.field_events force row level security;
alter table public.field_territories enable row level security;
alter table public.field_territories force row level security;
alter table public.field_products enable row level security;
alter table public.field_products force row level security;
revoke all on public.field_events, public.field_territories, public.field_products from public, anon, authenticated;
grant select, insert, update, delete on public.field_events, public.field_territories, public.field_products to service_role;
