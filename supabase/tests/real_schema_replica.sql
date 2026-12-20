-- Réplica del esquema real de Supabase (proyecto del usuario), generada desde la API OpenAPI
-- el 2026-12-20. Solo estructura: columnas, tipos, NOT NULL, valores por defecto y claves
-- foráneas. NO incluye restricciones CHECK, políticas RLS, triggers ni funciones (no son
-- visibles por la API). Sirve para probar la migración en local; no se aplica en Supabase.
-- Regenerar: python3 scripts/replica_from_openapi.py spec.json > supabase/tests/real_schema_replica.sql

create table public.bound_devices (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  device_link_id uuid,
  role text not null,
  device_label text not null,
  device_fingerprint text not null,
  last_seen_at timestamptz default now() not null,
  revoked_at timestamptz,
  created_at timestamptz default now() not null,
  battery_level integer,
  battery_charging boolean,
  is_online boolean default true not null
);
create table public.cash_shifts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  opened_at timestamptz default now() not null,
  closed_at timestamptz,
  status text default 'open' not null
);
create table public.device_links (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  role text not null,
  token_hash text not null,
  label text default 'Enlace de vinculación' not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz default now() not null
);
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  order_id uuid not null,
  station text not null,
  title text not null,
  qty integer default 1 not null,
  unit_price_cents integer default 0 not null,
  notes text default '' not null,
  status text default 'pending' not null,
  created_at timestamptz default now() not null,
  ready_at timestamptz,
  updated_at timestamptz default now() not null
);
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  table_id uuid not null,
  opened_by_staff_id uuid,
  status text default 'open' not null,
  opened_at timestamptz default now() not null,
  closed_at timestamptz,
  updated_at timestamptz default now() not null
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  cash_shift_id uuid not null,
  order_id uuid not null,
  client_op_id text,
  method text not null,
  amount_cents integer not null,
  tip_cents integer default 0 not null,
  created_at timestamptz default now() not null
);
create table public.pin_auth_attempts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  actor_user_id uuid,
  device_key text default 'default' not null,
  success boolean not null,
  reason text not null,
  created_at timestamptz default now() not null
);
create table public.restaurant_members (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  user_id uuid not null,
  role text not null,
  created_at timestamptz default now() not null
);
create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null,
  created_at timestamptz default now() not null
);
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  staff_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  zone_id uuid,
  swap_requested boolean default false not null,
  swap_approved_by uuid
);
create table public.staff_members (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  user_id uuid,
  full_name text not null,
  role text not null,
  pin_hash text not null,
  active boolean default true not null,
  hourly_tip_weight numeric default 1.0 not null,
  created_at timestamptz default now() not null
);
create table public.table_groups (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  label text not null,
  primary_table_id uuid not null,
  member_table_ids uuid[] not null,
  order_id uuid,
  status text default 'active' not null,
  created_by uuid,
  created_at timestamptz default now() not null,
  closed_at timestamptz
);
create table public.tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  zone_id uuid not null,
  label text not null,
  shape text not null,
  x_pct numeric default 0 not null,
  y_pct numeric default 0 not null,
  w_pct numeric default 12 not null,
  h_pct numeric default 12 not null,
  rotation_deg integer default 0 not null,
  seats integer default 0 not null,
  status text default 'free' not null,
  assigned_staff_id uuid,
  updated_at timestamptz default now() not null
);
create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  staff_id uuid not null,
  clock_in timestamptz default now() not null,
  clock_out timestamptz,
  break_minutes integer default 0 not null,
  source text default 'pin' not null,
  paused_at timestamptz
);
create table public.time_entry_corrections (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  time_entry_id uuid not null,
  corrected_by_staff_id uuid,
  corrected_by_user_id uuid default auth.uid() not null,
  prev_clock_in timestamptz not null,
  prev_clock_out timestamptz,
  prev_break_minutes integer not null,
  new_clock_in timestamptz not null,
  new_clock_out timestamptz,
  new_break_minutes integer not null,
  reason text not null,
  created_at timestamptz default now() not null
);
create table public.zones (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  name text not null,
  sort_order integer default 0 not null,
  layout_variant text default 'default' not null,
  created_at timestamptz default now() not null
);

alter table public.bound_devices add foreign key (restaurant_id) references public.restaurants (id);
alter table public.bound_devices add foreign key (device_link_id) references public.device_links (id);
alter table public.cash_shifts add foreign key (restaurant_id) references public.restaurants (id);
alter table public.device_links add foreign key (restaurant_id) references public.restaurants (id);
alter table public.order_items add foreign key (restaurant_id) references public.restaurants (id);
alter table public.order_items add foreign key (order_id) references public.orders (id);
alter table public.orders add foreign key (restaurant_id) references public.restaurants (id);
alter table public.orders add foreign key (table_id) references public.tables (id);
alter table public.orders add foreign key (opened_by_staff_id) references public.staff_members (id);
alter table public.payments add foreign key (restaurant_id) references public.restaurants (id);
alter table public.payments add foreign key (cash_shift_id) references public.cash_shifts (id);
alter table public.payments add foreign key (order_id) references public.orders (id);
alter table public.pin_auth_attempts add foreign key (restaurant_id) references public.restaurants (id);
alter table public.restaurant_members add foreign key (restaurant_id) references public.restaurants (id);
alter table public.shifts add foreign key (restaurant_id) references public.restaurants (id);
alter table public.shifts add foreign key (staff_id) references public.staff_members (id);
alter table public.shifts add foreign key (zone_id) references public.zones (id);
alter table public.shifts add foreign key (swap_approved_by) references public.staff_members (id);
alter table public.staff_members add foreign key (restaurant_id) references public.restaurants (id);
alter table public.table_groups add foreign key (restaurant_id) references public.restaurants (id);
alter table public.table_groups add foreign key (primary_table_id) references public.tables (id);
alter table public.table_groups add foreign key (order_id) references public.orders (id);
alter table public.tables add foreign key (restaurant_id) references public.restaurants (id);
alter table public.tables add foreign key (zone_id) references public.zones (id);
alter table public.tables add foreign key (assigned_staff_id) references public.staff_members (id);
alter table public.time_entries add foreign key (restaurant_id) references public.restaurants (id);
alter table public.time_entries add foreign key (staff_id) references public.staff_members (id);
alter table public.time_entry_corrections add foreign key (restaurant_id) references public.restaurants (id);
alter table public.time_entry_corrections add foreign key (time_entry_id) references public.time_entries (id);
alter table public.time_entry_corrections add foreign key (corrected_by_staff_id) references public.staff_members (id);
alter table public.zones add foreign key (restaurant_id) references public.restaurants (id);

create view public.staff_members_public as
  select id, restaurant_id, user_id, full_name, role, active, hourly_tip_weight, created_at from public.staff_members;

alter table public.bound_devices enable row level security;
alter table public.cash_shifts enable row level security;
alter table public.device_links enable row level security;
alter table public.order_items enable row level security;
alter table public.orders enable row level security;
alter table public.payments enable row level security;
alter table public.pin_auth_attempts enable row level security;
alter table public.restaurant_members enable row level security;
alter table public.restaurants enable row level security;
alter table public.shifts enable row level security;
alter table public.staff_members enable row level security;
alter table public.table_groups enable row level security;
alter table public.tables enable row level security;
alter table public.time_entries enable row level security;
alter table public.time_entry_corrections enable row level security;
alter table public.zones enable row level security;
-- Como se observó en el proyecto real: sin permisos de tabla para los roles de la API.
revoke all on all tables in schema public from anon, authenticated, service_role;
