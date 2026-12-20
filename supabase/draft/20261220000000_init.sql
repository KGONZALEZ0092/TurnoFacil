-- TurnoFácil · esquema inicial
--
-- Multi-tenant por restaurant_id con RLS en todas las tablas.
-- Quién pertenece a un local:
--   · Gerentes/propietarios: usuarios de Supabase Auth en `memberships`.
--   · Móviles/tablets de sala y cocina: usuarios anónimos de Supabase Auth
--     vinculados con un QR/enlace (`device_links` → `bound_devices`).
-- Las operaciones sensibles (PIN, cobro, cierre de turno, fichajes,
-- vinculación) solo se hacen mediante funciones RPC `security definer`.

create extension if not exists pgcrypto with schema extensions;

-- ─────────────────────────────────────────────────────────────────────────────
-- Tablas
-- ─────────────────────────────────────────────────────────────────────────────

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  alert_minutes integer not null default 12 check (alert_minutes between 1 and 240),
  has_kitchen_display boolean not null default true,
  tip_split_mode text not null default 'hours' check (tip_split_mode in ('hours', 'weight', 'equal')),
  -- Recibe los códigos para vincular dispositivos de gerente. No se concede SELECT (ver permisos).
  owner_email text check (owner_email is null or owner_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at timestamptz not null default now()
);

create table public.memberships (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'manager')),
  created_at timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

-- Enlaces/QR de vinculación.
--   printed   : QR para imprimir (barra, cocina). No caduca; uno activo por rol; el gerente
--               puede volver a verlo (printed_token) y renovarlo, invalidando el papel anterior.
--   temporary : enlace para enviar por mensaje. Caduca y solo se guarda su hash.
create table public.device_links (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  label text not null check (length(btrim(label)) > 0),
  role text not null check (role in ('waiter', 'kitchen', 'manager')),
  kind text not null default 'temporary' check (kind in ('printed', 'temporary')),
  token_hash text not null unique,
  -- Solo en QR impresos, para reimprimir. Nunca se concede SELECT sobre esta columna.
  printed_token text,
  expires_at timestamptz,
  revoked_at timestamptz,
  used_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'printed') = (expires_at is null)),
  check ((kind = 'printed') = (printed_token is not null)),
  -- El acceso de gerente solo existe como QR impreso con segunda barrera.
  check (role <> 'manager' or kind = 'printed')
);
create index device_links_restaurant_idx on public.device_links (restaurant_id);
create unique index device_links_one_printed_per_role
  on public.device_links (restaurant_id, role) where kind = 'printed' and revoked_at is null;

create table public.bound_devices (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  auth_user_id uuid not null unique references auth.users (id) on delete cascade,
  device_link_id uuid references public.device_links (id) on delete set null,
  label text not null check (length(btrim(label)) > 0),
  role text not null check (role in ('waiter', 'kitchen', 'manager')),
  -- Dispositivo de gerente: solo tiene permisos de gerente mientras está desbloqueado con un
  -- PIN de gerente (verify_staff_pin). «Bloquear PIN» (lock_device_session) lo vuelve a cerrar.
  manager_unlocked_until timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  battery_pct smallint check (battery_pct between 0 and 100),
  charging boolean,
  revoked_at timestamptz
);
create index bound_devices_restaurant_idx on public.bound_devices (restaurant_id);

-- Solicitudes creadas al escanear el QR de gerente. No dan acceso por sí solas: se confirman
-- con el código enviado al email del dueño (confirm_manager_binding) o con la aprobación de un
-- gerente conectado (decide_manager_bind_request).
create table public.manager_bind_requests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  device_link_id uuid not null references public.device_links (id) on delete cascade,
  -- Sesión anónima del dispositivo que pide acceso: solo ella puede confirmar con el código.
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  label text not null check (length(btrim(label)) > 0),
  code_hash text not null,
  attempts smallint not null default 0,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  sent_to text not null,
  bound_device_id uuid references public.bound_devices (id) on delete set null,
  decided_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index manager_bind_requests_pending_idx on public.manager_bind_requests (restaurant_id) where status = 'pending';

-- Códigos de activación (uno por local contratado). Se generan con la service_role al cobrar
-- la suscripción; solo se guarda su hash. Ningún cliente puede leerlos.
create table public.activation_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  note text,
  expires_at timestamptz,
  used_at timestamptz,
  used_by uuid references auth.users (id) on delete set null,
  restaurant_id uuid references public.restaurants (id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.activation_attempts (
  id bigint generated always as identity primary key,
  auth_user_id uuid not null,
  success boolean not null,
  at timestamptz not null default now()
);

-- Intentos de PIN por sesión (bloqueo tras fallos seguidos). Sin acceso desde clientes.
create table public.pin_attempts (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  auth_user_id uuid not null,
  success boolean not null,
  at timestamptz not null default now()
);
create index pin_attempts_user_at_idx on public.pin_attempts (auth_user_id, at desc);

-- Correos pendientes de enviar (códigos de vinculación de gerente). Los envía una Edge Function
-- con la service_role; ningún cliente puede leerlos.
create table public.email_outbox (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  to_email text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);


create table public.zones (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  sort_order integer not null default 0,
  unique (restaurant_id, id)
);

create table public.floor_elements (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  zone_id uuid not null,
  label text not null check (length(btrim(label)) > 0),
  shape text not null check (shape in ('square', 'rect', 'circle', 'bar', 'wall', 'column')),
  style text not null default 'standard' check (style in ('standard', 'wood', 'contrast')),
  seats smallint not null default 0 check (seats between 0 and 20),
  x_pct numeric(5, 2) not null check (x_pct between 0 and 100),
  y_pct numeric(5, 2) not null check (y_pct between 0 and 100),
  w_pct numeric(5, 2) not null check (w_pct > 0 and w_pct <= 100),
  h_pct numeric(5, 2) not null check (h_pct > 0 and h_pct <= 100),
  rotation_deg numeric(5, 2) not null default 0 check (rotation_deg >= 0 and rotation_deg < 360),
  status text not null default 'free' check (status in ('free', 'occupied', 'bill_requested', 'cleaning')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, id),
  foreign key (restaurant_id, zone_id) references public.zones (restaurant_id, id) on delete cascade
);
create index floor_elements_zone_idx on public.floor_elements (restaurant_id, zone_id);

create table public.table_groups (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  member_ids uuid[] not null check (cardinality(member_ids) >= 2),
  created_at timestamptz not null default now()
);
create index table_groups_restaurant_idx on public.table_groups (restaurant_id);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  category text not null check (category in ('drinks', 'tapas', 'food')),
  price_cents integer not null check (price_cents >= 0),
  station text not null check (station in ('bar', 'kitchen')),
  active boolean not null default true,
  sort_order integer not null default 0,
  unique (restaurant_id, id)
);
create unique index menu_items_unique_name on public.menu_items (restaurant_id, category, lower(name));

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  full_name text not null check (length(btrim(full_name)) > 0),
  role text not null check (role in ('owner', 'manager', 'waiter', 'kitchen')),
  -- bcrypt (pgcrypto). Nunca se expone a los clientes: ver permisos por columna más abajo.
  pin_hash text,
  weight numeric(4, 2) not null default 1 check (weight >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, id)
);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  -- null si la mesa se borró del plano (el histórico se conserva).
  table_id uuid,
  waiter_staff_id uuid,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  last_sent_at timestamptz,
  closed_at timestamptz,
  unique (restaurant_id, id),
  foreign key (restaurant_id, table_id) references public.floor_elements (restaurant_id, id) on delete set null (table_id),
  foreign key (restaurant_id, waiter_staff_id) references public.staff (restaurant_id, id)
);
-- Una sola comanda abierta por mesa.
create unique index tickets_one_open_per_table on public.tickets (table_id) where status = 'open';
create index tickets_restaurant_open_idx on public.tickets (restaurant_id) where status = 'open';

create table public.ticket_lines (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  ticket_id uuid not null,
  menu_item_id uuid,
  name text not null,
  price_cents integer not null check (price_cents >= 0),
  qty integer not null check (qty > 0),
  station text not null check (station in ('bar', 'kitchen')),
  note text,
  status text not null default 'draft' check (status in ('draft', 'sent', 'ready')),
  sent_at timestamptz,
  ready_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (restaurant_id, ticket_id) references public.tickets (restaurant_id, id) on delete cascade,
  -- Si el gerente quita el producto de la carta, la línea conserva nombre y precio.
  foreign key (restaurant_id, menu_item_id) references public.menu_items (restaurant_id, id) on delete set null (menu_item_id)
);
create index ticket_lines_ticket_idx on public.ticket_lines (ticket_id);

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  tip_split_mode text check (tip_split_mode in ('hours', 'weight', 'equal')),
  closed_by uuid references auth.users (id) on delete set null,
  unique (restaurant_id, id)
);
-- Un solo turno abierto por local.
create unique index shifts_one_open_per_restaurant on public.shifts (restaurant_id) where closed_at is null;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  shift_id uuid not null,
  ticket_id uuid,
  table_label text not null,
  method text not null check (method in ('card', 'cash', 'mixed')),
  subtotal_cents integer not null check (subtotal_cents >= 0),
  tip_cents integer not null default 0 check (tip_cents >= 0),
  card_cents integer not null default 0 check (card_cents >= 0),
  cash_cents integer not null default 0 check (cash_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  staff_id uuid,
  paid_at timestamptz not null default now(),
  check (total_cents = subtotal_cents + tip_cents),
  check (card_cents + cash_cents = total_cents),
  foreign key (restaurant_id, shift_id) references public.shifts (restaurant_id, id),
  foreign key (restaurant_id, ticket_id) references public.tickets (restaurant_id, id),
  foreign key (restaurant_id, staff_id) references public.staff (restaurant_id, id)
);
create index payments_shift_idx on public.payments (restaurant_id, shift_id);

create table public.tip_allocations (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  shift_id uuid not null,
  staff_id uuid not null,
  share_cents integer not null check (share_cents >= 0),
  primary key (shift_id, staff_id),
  foreign key (restaurant_id, shift_id) references public.shifts (restaurant_id, id),
  foreign key (restaurant_id, staff_id) references public.staff (restaurant_id, id)
);

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  staff_id uuid not null,
  action text not null check (action in ('in', 'pause', 'resume', 'out')),
  at timestamptz not null default now(),
  correction_reason text,
  corrected_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (restaurant_id, staff_id) references public.staff (restaurant_id, id)
);
create index time_entries_staff_at_idx on public.time_entries (restaurant_id, staff_id, at);

-- ─────────────────────────────────────────────────────────────────────────────
-- Funciones de autorización (security definer para no recursar en RLS)
-- ─────────────────────────────────────────────────────────────────────────────

-- Rol del usuario actual en un local: owner | manager | waiter | kitchen | null.
create function public.tf_role(p_restaurant_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select m.role from public.memberships m
      where m.restaurant_id = p_restaurant_id and m.user_id = auth.uid()),
    -- Un dispositivo de gerente sin desbloquear con PIN no tiene ningún permiso.
    (select d.role from public.bound_devices d
      where d.restaurant_id = p_restaurant_id and d.auth_user_id = auth.uid() and d.revoked_at is null
        and (d.role <> 'manager' or d.manager_unlocked_until > now()))
  );
$$;

create function public.tf_is_member(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.tf_role(p_restaurant_id) is not null; $$;

create function public.tf_is_manager(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(public.tf_role(p_restaurant_id) in ('owner', 'manager'), false); $$;

-- Locales a los que tiene acceso el usuario actual (para el selector de local).
create function public.tf_my_restaurants()
returns table (restaurant_id uuid, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.restaurant_id, m.role from public.memberships m where m.user_id = auth.uid()
  union all
  select d.restaurant_id, d.role from public.bound_devices d
   where d.auth_user_id = auth.uid() and d.revoked_at is null;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Triggers de integridad
-- ─────────────────────────────────────────────────────────────────────────────

-- En sala solo se puede cambiar el estado de la mesa; el resto del plano es del gerente.
create function public.tf_floor_elements_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.tf_is_manager(new.restaurant_id) then
    if (new.restaurant_id, new.zone_id, new.label, new.shape, new.style, new.seats,
        new.x_pct, new.y_pct, new.w_pct, new.h_pct, new.rotation_deg)
       is distinct from
       (old.restaurant_id, old.zone_id, old.label, old.shape, old.style, old.seats,
        old.x_pct, old.y_pct, old.w_pct, old.h_pct, old.rotation_deg) then
      raise exception 'Solo el gerente puede editar el plano' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger floor_elements_guard
  before update on public.floor_elements
  for each row execute function public.tf_floor_elements_guard();

-- No se pueden borrar mesas con comanda abierta.
create function public.tf_floor_elements_no_delete_open()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.tickets t
      join public.ticket_lines l on l.ticket_id = t.id
     where t.table_id = old.id and t.status = 'open'
  ) then
    raise exception '% tiene una comanda abierta: cóbrala antes de borrarla', old.label using errcode = 'P0001';
  end if;
  -- Las comandas vacías y las uniones de mesas no deben impedir el borrado.
  delete from public.tickets t where t.table_id = old.id and t.status = 'open';
  update public.table_groups g set member_ids = array_remove(g.member_ids, old.id)
   where old.id = any (g.member_ids);
  delete from public.table_groups g where cardinality(g.member_ids) < 2;
  return old;
end;
$$;

create trigger floor_elements_no_delete_open
  before delete on public.floor_elements
  for each row execute function public.tf_floor_elements_no_delete_open();

-- Las líneas ya enviadas solo cambian de estado (sent ⇄ ready), no de producto, precio ni cantidad.
create function public.tf_ticket_lines_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and not public.tf_is_manager(old.restaurant_id) then
      raise exception 'Solo el gerente puede anular líneas ya enviadas' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.status <> 'draft'
     and (new.name, new.price_cents, new.qty, new.menu_item_id, new.ticket_id, new.restaurant_id)
         is distinct from (old.name, old.price_cents, old.qty, old.menu_item_id, old.ticket_id, old.restaurant_id)
     and not public.tf_is_manager(old.restaurant_id) then
    raise exception 'La línea ya se envió a barra/cocina' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger ticket_lines_guard
  before update or delete on public.ticket_lines
  for each row execute function public.tf_ticket_lines_guard();

-- ─────────────────────────────────────────────────────────────────────────────
-- RLS
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.restaurants enable row level security;
alter table public.memberships enable row level security;
alter table public.bound_devices enable row level security;
alter table public.device_links enable row level security;
alter table public.zones enable row level security;
alter table public.floor_elements enable row level security;
alter table public.table_groups enable row level security;
alter table public.menu_items enable row level security;
alter table public.staff enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_lines enable row level security;
alter table public.shifts enable row level security;
alter table public.payments enable row level security;
alter table public.tip_allocations enable row level security;
alter table public.time_entries enable row level security;
alter table public.manager_bind_requests enable row level security;
alter table public.pin_attempts enable row level security;
alter table public.email_outbox enable row level security;
alter table public.activation_codes enable row level security;
alter table public.activation_attempts enable row level security;

-- restaurants
create policy restaurants_select on public.restaurants for select to authenticated
  using (public.tf_is_member(id));
create policy restaurants_update on public.restaurants for update to authenticated
  using (public.tf_is_manager(id)) with check (public.tf_is_manager(id));

-- memberships (altas solo vía RPC activate_restaurant o por el service role)
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.tf_is_manager(restaurant_id));

-- dispositivos (altas solo vía RPC redeem_device_link / rotate_printed_link / create_temporary_link)
create policy bound_devices_select on public.bound_devices for select to authenticated
  using (public.tf_is_manager(restaurant_id) or auth_user_id = auth.uid());
create policy bound_devices_update on public.bound_devices for update to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));
create policy manager_bind_requests_select on public.manager_bind_requests for select to authenticated
  using (public.tf_is_manager(restaurant_id));
create policy device_links_select on public.device_links for select to authenticated
  using (public.tf_is_manager(restaurant_id));
create policy device_links_update on public.device_links for update to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));

-- zonas y carta: lectura para todo el equipo, escritura del gerente
create policy zones_select on public.zones for select to authenticated using (public.tf_is_member(restaurant_id));
create policy zones_write on public.zones for all to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));
create policy menu_items_select on public.menu_items for select to authenticated using (public.tf_is_member(restaurant_id));
create policy menu_items_write on public.menu_items for all to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));

-- plano: todo el equipo lee y cambia estados (el trigger limita qué columnas); alta/baja solo gerente
create policy floor_elements_select on public.floor_elements for select to authenticated using (public.tf_is_member(restaurant_id));
create policy floor_elements_update on public.floor_elements for update to authenticated
  using (public.tf_is_member(restaurant_id)) with check (public.tf_is_member(restaurant_id));
create policy floor_elements_insert on public.floor_elements for insert to authenticated
  with check (public.tf_is_manager(restaurant_id));
create policy floor_elements_delete on public.floor_elements for delete to authenticated
  using (public.tf_is_manager(restaurant_id));

-- uniones de mesas, comandas y líneas: todo el equipo
create policy table_groups_all on public.table_groups for all to authenticated
  using (public.tf_is_member(restaurant_id)) with check (public.tf_is_member(restaurant_id));
create policy tickets_select on public.tickets for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tickets_insert on public.tickets for insert to authenticated
  with check (public.tf_is_member(restaurant_id) and status = 'open');
create policy tickets_update on public.tickets for update to authenticated
  using (public.tf_is_member(restaurant_id) and status = 'open')
  with check (public.tf_is_member(restaurant_id) and status = 'open'); -- el cierre se hace en checkout_table
create policy ticket_lines_all on public.ticket_lines for all to authenticated
  using (public.tf_is_member(restaurant_id)) with check (public.tf_is_member(restaurant_id));

-- equipo: lectura para todos (sin pin_hash), escritura del gerente
create policy staff_select on public.staff for select to authenticated using (public.tf_is_member(restaurant_id));
create policy staff_write on public.staff for all to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));

-- caja y fichajes: solo lectura directa; las escrituras van por RPC
create policy shifts_select on public.shifts for select to authenticated using (public.tf_is_member(restaurant_id));
create policy payments_select on public.payments for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tip_allocations_select on public.tip_allocations for select to authenticated using (public.tf_is_member(restaurant_id));
create policy time_entries_select on public.time_entries for select to authenticated using (public.tf_is_member(restaurant_id));

-- Permisos de tabla: nada para anon; staff sin la columna pin_hash.
revoke all on all tables in schema public from anon;
revoke all on public.pin_attempts, public.email_outbox, public.activation_codes, public.activation_attempts from authenticated;
revoke select, insert, update, delete on public.manager_bind_requests from authenticated;
grant select (id, restaurant_id, label, status, sent_to, created_at, expires_at) on public.manager_bind_requests to authenticated;
revoke select on public.restaurants from authenticated;
-- El gerente solo puede desconectar o renombrar dispositivos (no cambiarles el rol ni desbloquearlos).
revoke update on public.bound_devices from authenticated;
grant update (label, revoked_at) on public.bound_devices to authenticated;
grant select (id, name, alert_minutes, has_kitchen_display, tip_split_mode, created_at) on public.restaurants to authenticated;
revoke select, insert, update on public.staff from authenticated;
grant select (id, restaurant_id, full_name, role, weight, active, created_at) on public.staff to authenticated;
grant insert (restaurant_id, full_name, role, weight, active) on public.staff to authenticated;
grant update (full_name, role, weight, active) on public.staff to authenticated;
revoke select on public.device_links from authenticated;
grant select (id, restaurant_id, label, role, kind, expires_at, revoked_at, used_at, created_by, created_at) on public.device_links to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- RPC
-- ─────────────────────────────────────────────────────────────────────────────

-- Alta de un local con código de activación de un solo uso (ligado al pago/suscripción).
-- Quien lo canjea (sesión con email verificado) queda como owner; su email recibe los códigos
-- del QR de gerente. Crea zonas base, turno, la ficha del dueño con su PIN y los 3 QR impresos.
-- Devuelve {ok: true, restaurant_id, owner_staff_id} o {ok: false, error}. Los códigos
-- incorrectos no hacen raise para que el intento cuente (10 fallos por hora y sesión).
create function public.activate_restaurant(p_code text, p_name text, p_owner_name text, p_manager_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(auth.jwt() ->> 'email');
  v_code public.activation_codes;
  v_id uuid;
  v_owner uuid;
  v_role text;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) or v_email is null then
    raise exception 'Entra con tu email para dar de alta el local' using errcode = '42501';
  end if;
  if (select count(*) from public.activation_attempts a
       where a.auth_user_id = auth.uid() and not a.success and a.at > now() - interval '1 hour') >= 10 then
    raise exception 'Demasiados códigos incorrectos. Prueba dentro de una hora.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_name, ''))) not between 2 and 60 or length(btrim(coalesce(p_owner_name, ''))) not between 2 and 60 then
    raise exception 'Revisa el nombre del local y tu nombre' using errcode = '22023';
  end if;
  if p_manager_pin !~ '^\d{4}$' or p_manager_pin = any (array[
       '0000','1111','2222','3333','4444','5555','6666','7777','8888','9999',
       '0123','1234','2345','3456','4567','5678','6789','9876','8765','7654','6543','5432','4321','3210']) then
    raise exception 'PIN demasiado fácil (evita 1111 o 1234)' using errcode = '22023';
  end if;

  select * into v_code from public.activation_codes
   where code_hash = encode(extensions.digest(upper(btrim(p_code)), 'sha256'), 'hex')
   for update;
  if v_code.id is null or v_code.used_at is not null or (v_code.expires_at is not null and v_code.expires_at <= now()) then
    insert into public.activation_attempts (auth_user_id, success) values (auth.uid(), false);
    return jsonb_build_object('ok', false, 'error',
      case when v_code.used_at is not null then 'Este código ya se ha usado para dar de alta un local.'
           when v_code.id is not null then 'Este código ha caducado. Escríbenos y te enviamos otro.'
           else 'Código de activación no válido. Revisa el email de bienvenida o escríbenos.' end);
  end if;

  insert into public.restaurants (name, owner_email) values (btrim(p_name), v_email) returning id into v_id;
  insert into public.memberships (restaurant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.zones (restaurant_id, name, sort_order) values (v_id, 'Salón Interior', 0), (v_id, 'Terraza', 1);
  insert into public.shifts (restaurant_id) values (v_id);
  insert into public.staff (restaurant_id, full_name, role, pin_hash)
  values (v_id, btrim(p_owner_name), 'owner', extensions.crypt(p_manager_pin, extensions.gen_salt('bf', 8)))
  returning id into v_owner;
  foreach v_role in array array['waiter', 'kitchen', 'manager'] loop
    perform public.rotate_printed_link(v_id, v_role, false);
  end loop;
  update public.activation_codes set used_at = now(), used_by = auth.uid(), restaurant_id = v_id where id = v_code.id;
  insert into public.activation_attempts (auth_user_id, success) values (auth.uid(), true);
  return jsonb_build_object('ok', true, 'restaurant_id', v_id, 'owner_staff_id', v_owner);
end;
$$;

-- Identificación por PIN: compara contra el hash en servidor y devuelve el empleado.
-- Comprueba un PIN con bloqueo tras 5 fallos seguidos en 15 minutos (por sesión).
-- Con p_manager_only, solo vale el PIN de un gerente/dueño. Si la sesión es un dispositivo de
-- gerente y el PIN es de gerente, lo desbloquea durante 12 horas (o hasta «Bloquear PIN»).
-- No usa raise en los fallos para que el intento quede registrado.
create function public.verify_staff_pin(p_restaurant_id uuid, p_pin text, p_manager_only boolean default false)
returns table (id uuid, full_name text, role text, weight numeric, active boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.bound_devices;
  v_last_ok timestamptz;
  v_failures integer;
  v_staff public.staff;
begin
  select * into v_device from public.bound_devices d
   where d.restaurant_id = p_restaurant_id and d.auth_user_id = auth.uid() and d.revoked_at is null;
  if not public.tf_is_member(p_restaurant_id) and v_device.id is null then
    raise exception 'Sin acceso a este local' using errcode = '42501';
  end if;

  select max(a.at) into v_last_ok from public.pin_attempts a
   where a.auth_user_id = auth.uid() and a.success;
  select count(*) into v_failures from public.pin_attempts a
   where a.auth_user_id = auth.uid() and not a.success
     and a.at > greatest(coalesce(v_last_ok, '-infinity'), now() - interval '15 minutes');
  if v_failures >= 5 then
    raise exception 'Demasiados PIN incorrectos. Prueba de nuevo en unos minutos.' using errcode = '42501';
  end if;

  if p_pin ~ '^\d{4}$' then
    select * into v_staff from public.staff s
     where s.restaurant_id = p_restaurant_id
       and s.active
       and s.pin_hash is not null
       and s.pin_hash = extensions.crypt(p_pin, s.pin_hash)
       and (not p_manager_only or s.role in ('owner', 'manager'))
     limit 1;
  end if;

  insert into public.pin_attempts (restaurant_id, auth_user_id, success)
  values (p_restaurant_id, auth.uid(), v_staff.id is not null);
  if v_staff.id is null then
    return;
  end if;

  if v_device.role = 'manager' and v_staff.role in ('owner', 'manager') then
    update public.bound_devices d set manager_unlocked_until = now() + interval '12 hours' where d.id = v_device.id;
  end if;
  return query select v_staff.id, v_staff.full_name, v_staff.role, v_staff.weight, v_staff.active;
end;
$$;

-- «Bloquear PIN»: el dispositivo de gerente pierde los permisos hasta el siguiente PIN de gerente.
create function public.lock_device_session()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.bound_devices set manager_unlocked_until = null where auth_user_id = auth.uid();
$$;

create function public.set_staff_pin(p_staff_id uuid, p_pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant_id uuid;
begin
  select restaurant_id into v_restaurant_id from public.staff where id = p_staff_id;
  if v_restaurant_id is null or not public.tf_is_manager(v_restaurant_id) then
    raise exception 'Solo el gerente puede cambiar PINs' using errcode = '42501';
  end if;
  if p_pin !~ '^\d{4}$' then
    raise exception 'El PIN debe tener 4 dígitos' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.staff s
     where s.restaurant_id = v_restaurant_id and s.id <> p_staff_id and s.active
       and s.pin_hash is not null and s.pin_hash = extensions.crypt(p_pin, s.pin_hash)
  ) then
    raise exception 'Ese PIN ya lo usa otra persona del equipo' using errcode = '23505';
  end if;
  update public.staff set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)) where id = p_staff_id;
end;
$$;

-- Fichaje con validación de la secuencia (entrada → pausa/reanudar → salida).
create function public.clock_staff(p_staff_id uuid, p_action text)
returns public.time_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant_id uuid;
  v_last text;
  v_entry public.time_entries;
begin
  select restaurant_id into v_restaurant_id from public.staff where id = p_staff_id and active;
  if v_restaurant_id is null or not public.tf_is_member(v_restaurant_id) then
    raise exception 'Empleado no encontrado' using errcode = 'P0002';
  end if;
  select action into v_last from public.time_entries
   where staff_id = p_staff_id order by at desc, created_at desc limit 1;
  v_last := coalesce(v_last, 'out');
  if not (
       (v_last = 'out' and p_action = 'in')
    or (v_last in ('in', 'resume') and p_action in ('pause', 'out'))
    or (v_last = 'pause' and p_action in ('resume', 'out'))
  ) then
    raise exception 'No se puede fichar "%" después de "%"', p_action, v_last using errcode = 'P0001';
  end if;
  insert into public.time_entries (restaurant_id, staff_id, action)
  values (v_restaurant_id, p_staff_id, p_action)
  returning * into v_entry;
  return v_entry;
end;
$$;

-- Cobro atómico: pago + cierre de comanda + deshacer unión + mesa "por limpiar".
create function public.checkout_table(
  p_table_id uuid,
  p_method text,
  p_tip_cents integer,
  p_card_cents integer,
  p_cash_cents integer,
  p_staff_id uuid default null
)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.floor_elements;
  v_ticket public.tickets;
  v_shift_id uuid;
  v_subtotal integer;
  v_has_kds boolean;
  v_payment public.payments;
begin
  select * into v_table from public.floor_elements where id = p_table_id;
  if v_table.id is null or not public.tf_is_member(v_table.restaurant_id) then
    raise exception 'Mesa no encontrada' using errcode = 'P0002';
  end if;

  select * into v_ticket from public.tickets
   where table_id = p_table_id and status = 'open' for update;
  if v_ticket.id is null then
    raise exception 'La mesa no tiene nada que cobrar' using errcode = 'P0001';
  end if;

  select has_kitchen_display into v_has_kds from public.restaurants where id = v_table.restaurant_id;
  if v_has_kds and exists (select 1 from public.ticket_lines where ticket_id = v_ticket.id and status = 'draft') then
    raise exception 'Hay productos sin enviar: envíalos o elimínalos antes de cobrar' using errcode = 'P0001';
  end if;

  select coalesce(sum(price_cents * qty), 0) into v_subtotal from public.ticket_lines where ticket_id = v_ticket.id;
  if v_subtotal <= 0 then
    raise exception 'La mesa no tiene nada que cobrar' using errcode = 'P0001';
  end if;

  if p_tip_cents < 0 or p_card_cents < 0 or p_cash_cents < 0
     or p_card_cents + p_cash_cents <> v_subtotal + p_tip_cents
     or (p_method = 'card' and p_cash_cents <> 0)
     or (p_method = 'cash' and p_card_cents <> 0)
     or p_method not in ('card', 'cash', 'mixed') then
    raise exception 'El cobro no cuadra con el total de la mesa' using errcode = '22023';
  end if;

  select id into v_shift_id from public.shifts
   where restaurant_id = v_table.restaurant_id and closed_at is null;
  if v_shift_id is null then
    insert into public.shifts (restaurant_id) values (v_table.restaurant_id) returning id into v_shift_id;
  end if;

  insert into public.payments (
    restaurant_id, shift_id, ticket_id, table_label, method,
    subtotal_cents, tip_cents, card_cents, cash_cents, total_cents, staff_id
  ) values (
    v_table.restaurant_id, v_shift_id, v_ticket.id, v_table.label, p_method,
    v_subtotal, p_tip_cents, p_card_cents, p_cash_cents, v_subtotal + p_tip_cents,
    coalesce(p_staff_id, v_ticket.waiter_staff_id)
  ) returning * into v_payment;

  update public.tickets set status = 'closed', closed_at = now() where id = v_ticket.id;
  delete from public.table_groups where restaurant_id = v_table.restaurant_id and p_table_id = any (member_ids);
  update public.floor_elements set status = 'cleaning' where id = p_table_id;

  return v_payment;
end;
$$;

-- Cierre de turno: guarda el reparto de propinas (calculado en cliente con la
-- misma lógica de dominio), comprueba que cuadra al céntimo y abre turno nuevo.
create function public.close_shift(p_restaurant_id uuid, p_mode text, p_allocations jsonb)
returns public.shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.shifts;
  v_tips integer;
  v_alloc_sum integer;
begin
  if not public.tf_is_manager(p_restaurant_id) then
    raise exception 'Solo el gerente puede cerrar el turno' using errcode = '42501';
  end if;
  if p_mode not in ('hours', 'weight', 'equal') then
    raise exception 'Modo de reparto no válido' using errcode = '22023';
  end if;

  select * into v_shift from public.shifts
   where restaurant_id = p_restaurant_id and closed_at is null for update;
  if v_shift.id is null then
    raise exception 'No hay turno abierto' using errcode = 'P0002';
  end if;

  select coalesce(sum(tip_cents), 0) into v_tips from public.payments where shift_id = v_shift.id;
  select coalesce(sum((a ->> 'shareCents')::integer), 0) into v_alloc_sum
    from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) a;
  if v_alloc_sum <> v_tips then
    raise exception 'El reparto (% cts) no coincide con las propinas del turno (% cts)', v_alloc_sum, v_tips
      using errcode = '22023';
  end if;

  insert into public.tip_allocations (restaurant_id, shift_id, staff_id, share_cents)
  select p_restaurant_id, v_shift.id, (a ->> 'staffId')::uuid, (a ->> 'shareCents')::integer
    from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) a
   where (a ->> 'shareCents')::integer > 0;

  update public.shifts
     set closed_at = now(), tip_split_mode = p_mode, closed_by = auth.uid()
   where id = v_shift.id
  returning * into v_shift;

  insert into public.shifts (restaurant_id, opened_at) values (p_restaurant_id, v_shift.closed_at);
  return v_shift;
end;
$$;

-- Turno abierto del local (lo crea si no existe).
create function public.current_shift(p_restaurant_id uuid)
returns public.shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.shifts;
begin
  if not public.tf_is_member(p_restaurant_id) then
    raise exception 'Sin acceso a este local' using errcode = '42501';
  end if;
  select * into v_shift from public.shifts where restaurant_id = p_restaurant_id and closed_at is null;
  if v_shift.id is null then
    insert into public.shifts (restaurant_id) values (p_restaurant_id)
    on conflict do nothing;
    select * into v_shift from public.shifts where restaurant_id = p_restaurant_id and closed_at is null;
  end if;
  return v_shift;
end;
$$;

-- Enlace temporal (para enviar por mensaje). El token solo se devuelve aquí; en BD queda su hash.
create function public.create_temporary_link(p_restaurant_id uuid, p_role text, p_label text, p_ttl_minutes integer)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(18), 'hex');
begin
  if not public.tf_is_manager(p_restaurant_id) then
    raise exception 'Solo el gerente puede crear enlaces de vinculación' using errcode = '42501';
  end if;
  if p_role not in ('waiter', 'kitchen') then
    raise exception 'Para gerentes usa el QR de gerente: siempre pide segunda confirmación' using errcode = '22023';
  end if;
  if p_ttl_minutes is null or p_ttl_minutes < 1 or p_ttl_minutes > 60 * 24 * 7 then
    raise exception 'Un enlace temporal dura entre 1 minuto y 7 días' using errcode = '22023';
  end if;
  return query
    insert into public.device_links (restaurant_id, role, label, kind, token_hash, expires_at, created_by)
    values (p_restaurant_id, p_role, p_label, 'temporary', encode(extensions.digest(v_token, 'sha256'), 'hex'),
            now() + make_interval(mins => p_ttl_minutes), auth.uid())
    returning device_links.id, v_token, device_links.expires_at;
end;
$$;

-- Revoca los dispositivos activos vinculados con esos enlaces y devuelve sus ids.
create function public.tf_revoke_devices_of_links(p_link_ids uuid[])
returns uuid[]
language sql
security definer
set search_path = ''
as $$
  with revoked as (
    update public.bound_devices set revoked_at = now()
     where device_link_id = any (p_link_ids) and revoked_at is null
    returning id
  )
  select coalesce(array_agg(id), '{}') from revoked;
$$;

-- Renueva el QR impreso de un rol: invalida el anterior y, si se pide, desconecta
-- los dispositivos que entraron con QR impresos anteriores. Todo en una transacción.
create function public.rotate_printed_link(p_restaurant_id uuid, p_role text, p_revoke_devices boolean)
returns table (id uuid, token text, created_at timestamptz, revoked_link_ids uuid[], revoked_device_ids uuid[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(18), 'hex');
  v_previous uuid[];
  v_revoked_links uuid[];
  v_revoked_devices uuid[] := '{}';
begin
  if not public.tf_is_manager(p_restaurant_id) then
    raise exception 'Solo el gerente puede renovar los QR' using errcode = '42501';
  end if;
  if p_role not in ('waiter', 'kitchen', 'manager') then
    raise exception 'Rol no válido' using errcode = '22023';
  end if;
  select coalesce(array_agg(l.id), '{}') into v_previous
    from public.device_links l
   where l.restaurant_id = p_restaurant_id and l.role = p_role and l.kind = 'printed';
  with r as (
    update public.device_links l set revoked_at = now()
     where l.id = any (v_previous) and l.revoked_at is null
    returning l.id
  )
  select coalesce(array_agg(r.id), '{}') into v_revoked_links from r;
  if p_revoke_devices then
    v_revoked_devices := public.tf_revoke_devices_of_links(v_previous);
  end if;
  return query
    insert into public.device_links (restaurant_id, role, label, kind, token_hash, printed_token, created_by)
    values (p_restaurant_id, p_role, case p_role when 'kitchen' then 'QR Cocina / Barra' when 'manager' then 'QR Gerente' else 'QR Sala' end,
            'printed', encode(extensions.digest(v_token, 'sha256'), 'hex'), v_token, auth.uid())
    returning device_links.id, v_token, device_links.created_at, v_revoked_links, v_revoked_devices;
end;
$$;

-- QR impreso activo de un rol, con su token para mostrarlo/reimprimirlo. Solo gerente.
create function public.get_printed_link(p_restaurant_id uuid, p_role text)
returns table (id uuid, label text, token text, created_at timestamptz, used_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.tf_is_manager(p_restaurant_id) then
    raise exception 'Solo el gerente puede ver los QR' using errcode = '42501';
  end if;
  return query
    select l.id, l.label, l.printed_token, l.created_at, l.used_at
      from public.device_links l
     where l.restaurant_id = p_restaurant_id and l.role = p_role and l.kind = 'printed' and l.revoked_at is null;
end;
$$;

-- Revoca un enlace/QR y, opcionalmente, los dispositivos que entraron con él.
create function public.revoke_device_link(p_link_id uuid, p_revoke_devices boolean default false)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant_id uuid;
begin
  select restaurant_id into v_restaurant_id from public.device_links where id = p_link_id;
  if v_restaurant_id is null or not public.tf_is_manager(v_restaurant_id) then
    raise exception 'Enlace no encontrado' using errcode = 'P0002';
  end if;
  update public.device_links set revoked_at = coalesce(revoked_at, now()) where id = p_link_id;
  if p_revoke_devices then
    return public.tf_revoke_devices_of_links(array[p_link_id]);
  end if;
  return '{}';
end;
$$;

-- Crea (o reactiva) el dispositivo de la sesión indicada. Interna.
create function public.tf_bind_device(p_restaurant_id uuid, p_auth_user_id uuid, p_link_id uuid, p_label text, p_role text)
returns public.bound_devices
language sql
security definer
set search_path = ''
as $$
  insert into public.bound_devices (restaurant_id, auth_user_id, device_link_id, label, role, last_seen_at)
  values (p_restaurant_id, p_auth_user_id, p_link_id, p_label, p_role, now())
  on conflict (auth_user_id) do update
    set restaurant_id = excluded.restaurant_id,
        device_link_id = excluded.device_link_id,
        label = excluded.label,
        role = excluded.role,
        revoked_at = null,
        manager_unlocked_until = null,
        last_seen_at = now()
  returning *;
$$;

-- Vista pública de una solicitud de gerente (sin hash ni sesión). Interna.
create function public.tf_manager_request_json(r public.manager_bind_requests)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'label', r.label,
    'status', case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status end,
    'sent_to', r.sent_to, 'created_at', r.created_at, 'expires_at', r.expires_at,
    'bound_device_id', r.bound_device_id);
$$;

-- El dispositivo (sesión anónima de Supabase Auth) canjea el token.
--   Sala/cocina: queda vinculado al momento → {status: 'bound', device}.
--   Gerente: solo se crea una solicitud y se envía un código al email del dueño
--            → {status: 'pending_approval', request}.
create function public.redeem_device_link(p_token text, p_label text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.device_links;
  v_device public.bound_devices;
  v_label text;
  v_owner_email text;
  v_restaurant_name text;
  v_code text;
  v_request public.manager_bind_requests;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión en el dispositivo antes de vincularlo' using errcode = '42501';
  end if;
  select * into v_link from public.device_links
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
   for update;
  if v_link.id is null or v_link.revoked_at is not null then
    raise exception 'Este QR ya no es válido. Pide al gerente el QR nuevo.' using errcode = '42501';
  end if;
  if v_link.expires_at is not null and v_link.expires_at <= now() then
    raise exception 'Este enlace ha caducado. Pide al gerente uno nuevo.' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships where user_id = auth.uid()) then
    raise exception 'Esta sesión es de un gerente: usa un dispositivo sin sesión iniciada' using errcode = '42501';
  end if;
  v_label := coalesce(nullif(btrim(p_label), ''), v_link.label);
  update public.device_links set used_at = now() where id = v_link.id;

  if v_link.role <> 'manager' then
    v_device := public.tf_bind_device(v_link.restaurant_id, auth.uid(), v_link.id, v_label, v_link.role);
    return jsonb_build_object('status', 'bound', 'device', to_jsonb(v_device) - 'auth_user_id');
  end if;

  -- QR de gerente: segunda barrera.
  select r.owner_email, r.name into v_owner_email, v_restaurant_name from public.restaurants r where r.id = v_link.restaurant_id;
  if v_owner_email is null then
    raise exception 'El local no tiene email del dueño: el gerente debe entrar con su cuenta' using errcode = '42501';
  end if;
  if (select count(*) from public.manager_bind_requests q
       where q.device_link_id = v_link.id and q.status = 'pending' and q.expires_at > now()) >= 3 then
    raise exception 'Ya hay varias solicitudes de gerente pendientes. Espera unos minutos o pide que las revisen.' using errcode = '23505';
  end if;
  v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.manager_bind_requests
    (restaurant_id, device_link_id, auth_user_id, label, code_hash, sent_to, expires_at)
  values
    (v_link.restaurant_id, v_link.id, auth.uid(), v_label, extensions.crypt(v_code, extensions.gen_salt('bf', 8)),
     left(split_part(v_owner_email, '@', 1), 1) || '***@' || split_part(v_owner_email, '@', 2),
     now() + interval '10 minutes')
  returning * into v_request;
  insert into public.email_outbox (restaurant_id, to_email, subject, body)
  values (v_link.restaurant_id, v_owner_email,
          'Código para dar acceso de gerente a «' || v_label || '»',
          'Alguien ha escaneado el QR de gerente de ' || v_restaurant_name || ' desde «' || v_label || '». '
          || 'Si eres tú o lo autorizas, introduce este código en ese dispositivo: ' || v_code
          || '. Caduca en 10 minutos. Si no lo reconoces, ignóralo y renueva el QR de gerente.');
  return jsonb_build_object('status', 'pending_approval', 'request', public.tf_manager_request_json(v_request));
end;
$$;

-- El dispositivo que pidió acceso confirma con el código del email.
-- Devuelve {ok: true, device} o {ok: false, attempts_left}. Los fallos no hacen raise
-- para que el intento cuente; al 5.º fallo la solicitud queda rechazada.
create function public.confirm_manager_binding(p_request_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.manager_bind_requests;
  v_device public.bound_devices;
begin
  select * into v_req from public.manager_bind_requests
   where id = p_request_id and auth_user_id = auth.uid()
   for update;
  if v_req.id is null then
    raise exception 'Solicitud no encontrada. Vuelve a escanear el QR de gerente.' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'Esta solicitud ya está resuelta.' using errcode = '23505';
  end if;
  if v_req.expires_at <= now() then
    raise exception 'La solicitud ha caducado. Vuelve a escanear el QR de gerente.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.device_links l where l.id = v_req.device_link_id and l.revoked_at is null) then
    raise exception 'Este QR ya no es válido. Pide al gerente el QR nuevo.' using errcode = '42501';
  end if;
  if v_req.code_hash <> extensions.crypt(coalesce(btrim(p_code), ''), v_req.code_hash) then
    update public.manager_bind_requests
       set attempts = attempts + 1,
           status = case when attempts + 1 >= 5 then 'rejected' else status end
     where id = v_req.id;
    return jsonb_build_object('ok', false, 'attempts_left', greatest(0, 5 - (v_req.attempts + 1)));
  end if;
  v_device := public.tf_bind_device(v_req.restaurant_id, v_req.auth_user_id, v_req.device_link_id, v_req.label, 'manager');
  update public.manager_bind_requests set status = 'approved', bound_device_id = v_device.id where id = v_req.id;
  return jsonb_build_object('ok', true, 'device', to_jsonb(v_device) - 'auth_user_id');
end;
$$;

-- Estado de una solicitud: para el dispositivo que la hizo (y su dispositivo si se aprobó).
create function public.get_manager_bind_request(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.manager_bind_requests;
begin
  select * into v_req from public.manager_bind_requests where id = p_request_id and auth_user_id = auth.uid();
  if v_req.id is null then
    raise exception 'Solicitud no encontrada. Vuelve a escanear el QR de gerente.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'request', public.tf_manager_request_json(v_req),
    'device', (select to_jsonb(d) - 'auth_user_id' from public.bound_devices d
                where d.id = v_req.bound_device_id and d.revoked_at is null));
end;
$$;

-- Un gerente conectado (y desbloqueado) aprueba o rechaza una solicitud.
create function public.decide_manager_bind_request(p_request_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.manager_bind_requests;
  v_device public.bound_devices;
begin
  select * into v_req from public.manager_bind_requests where id = p_request_id for update;
  if v_req.id is null or not public.tf_is_manager(v_req.restaurant_id) then
    raise exception 'Solicitud no encontrada' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'Esta solicitud ya está resuelta.' using errcode = '23505';
  end if;
  if v_req.expires_at <= now() then
    raise exception 'La solicitud ha caducado. Vuelve a escanear el QR de gerente.' using errcode = '42501';
  end if;
  if not p_approve then
    update public.manager_bind_requests set status = 'rejected', decided_by = auth.uid() where id = v_req.id;
    return;
  end if;
  if not exists (select 1 from public.device_links l where l.id = v_req.device_link_id and l.revoked_at is null) then
    raise exception 'Este QR ya no es válido. Pide al gerente el QR nuevo.' using errcode = '42501';
  end if;
  v_device := public.tf_bind_device(v_req.restaurant_id, v_req.auth_user_id, v_req.device_link_id, v_req.label, 'manager');
  update public.manager_bind_requests
     set status = 'approved', bound_device_id = v_device.id, decided_by = auth.uid()
   where id = v_req.id;
end;
$$;

-- Latido del dispositivo (última conexión y batería para el panel del gerente).
create function public.device_heartbeat(p_battery_pct smallint default null, p_charging boolean default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.bound_devices
     set last_seen_at = now(),
         battery_pct = coalesce(p_battery_pct, battery_pct),
         charging = coalesce(p_charging, charging)
   where auth_user_id = auth.uid() and revoked_at is null;
$$;

-- Ninguna RPC es para usuarios sin sesión.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
-- Funciones internas: solo se usan desde otras funciones security definer.
revoke execute on function public.tf_revoke_devices_of_links(uuid[]) from authenticated;
revoke execute on function public.tf_bind_device(uuid, uuid, uuid, text, text) from authenticated;
revoke execute on function public.tf_manager_request_json(public.manager_bind_requests) from authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Realtime
-- ─────────────────────────────────────────────────────────────────────────────

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.restaurants, public.floor_elements, public.table_groups,
      public.tickets, public.ticket_lines, public.payments, public.shifts,
      public.staff, public.time_entries, public.bound_devices, public.menu_items,
      public.manager_bind_requests;
  end if;
end;
$$;
