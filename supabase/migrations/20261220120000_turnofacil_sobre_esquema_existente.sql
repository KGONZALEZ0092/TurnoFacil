-- ═════════════════════════════════════════════════════════════════════════════
-- TurnoFácil sobre el esquema existente del proyecto (migración ADITIVA).
--
-- Qué hace:
--   · Añade columnas y tablas que faltan (carta, ajustes del local, reparto de
--     propinas, pausas de fichaje, QR impresos, acceso de gerente, alta con código).
--   · Añade funciones RPC propias (nombres nuevos: no toca las *_rpc existentes),
--     triggers de integridad, políticas RLS (prefijo tf_) y permisos por columna.
-- Qué NO hace:
--   · No borra ni renombra tablas, columnas, funciones ni políticas existentes.
--   · No cambia datos, salvo: order_items.sent_at = created_at en las líneas antiguas
--     (ya estaban enviadas) y device_links.kind = 'temporary' por defecto.
--
-- Antes de cambiar nada, el bloque «Comprobación previa» revisa que el esquema es
-- compatible (columnas, restricciones CHECK, datos, nombres de función). Si algo no
-- encaja, aborta con la lista de problemas y NO se aplica nada (todo va en una
-- transacción: SQL Editor y `supabase db push` la ejecutan entera o nada).
-- ═════════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto with schema extensions;

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. Comprobación previa (solo lee; aborta si hay incompatibilidades)
-- ─────────────────────────────────────────────────────────────────────────────
do $preflight$
declare
  problems text[] := '{}';
  warnings text[] := '{}';
  r record;
  c record;
  v text;
  expr text;
  ok boolean;
  -- Columnas existentes que usa TurnoFácil.
  required_cols text[] := array[
    'restaurants.id', 'restaurants.name', 'restaurants.slug',
    'restaurant_members.restaurant_id', 'restaurant_members.user_id', 'restaurant_members.role',
    'zones.id', 'zones.restaurant_id', 'zones.name', 'zones.sort_order',
    'tables.id', 'tables.restaurant_id', 'tables.zone_id', 'tables.label', 'tables.shape', 'tables.x_pct',
    'tables.y_pct', 'tables.w_pct', 'tables.h_pct', 'tables.rotation_deg', 'tables.seats', 'tables.status',
    'tables.assigned_staff_id', 'tables.updated_at',
    'table_groups.id', 'table_groups.restaurant_id', 'table_groups.label', 'table_groups.primary_table_id',
    'table_groups.member_table_ids', 'table_groups.created_at',
    'orders.id', 'orders.restaurant_id', 'orders.table_id', 'orders.opened_by_staff_id', 'orders.status',
    'orders.opened_at', 'orders.closed_at',
    'order_items.id', 'order_items.restaurant_id', 'order_items.order_id', 'order_items.station',
    'order_items.title', 'order_items.qty', 'order_items.unit_price_cents', 'order_items.notes',
    'order_items.status', 'order_items.created_at', 'order_items.ready_at',
    'cash_shifts.id', 'cash_shifts.restaurant_id', 'cash_shifts.opened_at', 'cash_shifts.closed_at', 'cash_shifts.status',
    'payments.id', 'payments.restaurant_id', 'payments.cash_shift_id', 'payments.order_id', 'payments.client_op_id',
    'payments.method', 'payments.amount_cents', 'payments.tip_cents', 'payments.created_at',
    'staff_members.id', 'staff_members.restaurant_id', 'staff_members.full_name', 'staff_members.role',
    'staff_members.pin_hash', 'staff_members.active', 'staff_members.hourly_tip_weight',
    'time_entries.id', 'time_entries.restaurant_id', 'time_entries.staff_id', 'time_entries.clock_in',
    'time_entries.clock_out', 'time_entries.break_minutes', 'time_entries.paused_at',
    'time_entry_corrections.time_entry_id', 'time_entry_corrections.reason', 'time_entry_corrections.created_at',
    'time_entry_corrections.corrected_by_user_id', 'time_entry_corrections.prev_clock_in', 'time_entry_corrections.prev_clock_out',
    'time_entry_corrections.prev_break_minutes', 'time_entry_corrections.new_clock_in', 'time_entry_corrections.new_clock_out',
    'time_entry_corrections.new_break_minutes',
    'device_links.id', 'device_links.restaurant_id', 'device_links.role', 'device_links.token_hash',
    'device_links.label', 'device_links.expires_at', 'device_links.revoked_at', 'device_links.created_by',
    'bound_devices.id', 'bound_devices.restaurant_id', 'bound_devices.device_link_id', 'bound_devices.role',
    'bound_devices.device_label', 'bound_devices.device_fingerprint', 'bound_devices.last_seen_at',
    'bound_devices.revoked_at', 'bound_devices.battery_level', 'bound_devices.battery_charging',
    'pin_auth_attempts.restaurant_id', 'pin_auth_attempts.actor_user_id', 'pin_auth_attempts.device_key',
    'pin_auth_attempts.success', 'pin_auth_attempts.reason', 'pin_auth_attempts.created_at',
    'shifts.restaurant_id', 'shifts.staff_id', 'shifts.starts_at', 'shifts.ends_at', 'shifts.zone_id',
    'shifts.swap_requested', 'shifts.swap_approved_by'];
  -- Valores que TurnoFácil escribe en columnas de texto existentes.
  needed_values jsonb := '{
    "tables.status": ["free", "occupied", "bill_requested", "cleaning"],
    "tables.shape": ["square", "rect", "circle", "bar", "wall", "column"],
    "orders.status": ["open", "closed"],
    "order_items.status": ["pending", "ready"],
    "order_items.station": ["bar", "kitchen"],
    "cash_shifts.status": ["open", "closed"],
    "payments.method": ["card", "cash"],
    "staff_members.role": ["owner", "manager", "waiter", "kitchen"],
    "restaurant_members.role": ["owner"],
    "device_links.role": ["waiter", "kitchen", "manager"],
    "bound_devices.role": ["waiter", "kitchen", "manager"],
    "time_entries.source": ["pin"],
    "pin_auth_attempts.device_key": ["turnofacil"],
    "pin_auth_attempts.reason": ["pin_ok", "pin_incorrecto"]
  }';
  tbl text;
  col text;
  -- Funciones que crea esta migración: no deben existir ya.
  new_functions text[] := array[
    'tf_role', 'tf_is_member', 'tf_is_manager', 'tf_my_restaurants', 'tf_tables_guard', 'tf_order_items_guard',
    'tf_revoke_devices_of_links', 'tf_bind_device', 'tf_manager_request_json', 'tf_device_json', 'tf_slugify',
    'activate_restaurant', 'issue_activation_code', 'verify_staff_pin', 'lock_device_session', 'set_staff_pin', 'clock_staff',
    'checkout_table', 'close_shift', 'current_shift', 'delete_floor_elements', 'create_temporary_link',
    'rotate_printed_link', 'get_printed_link', 'revoke_device_link', 'redeem_device_link',
    'confirm_manager_binding', 'get_manager_bind_request', 'decide_manager_bind_request', 'device_heartbeat',
    'clock_staff_by_pin', 'correct_work_session', 'request_shift_swap', 'resolve_shift_swap', 'tf_shifts_guard',
    'tf_order_items_price', 'tf_orders_guard', 'tf_manager_ok', 'adjust_order_line', 'set_order_discount',
    'seat_reservation', 'tf_price_line', 'tf_apply_guest_order', 'tf_guest_table', 'tf_guest_rate_check', 'table_menu_links', 'renew_table_menu_link',
    'resolve_guest_request', 'guest_menu', 'guest_submit_order', 'guest_call', 'guest_request_status'];
begin
  -- 1) Columnas
  foreach v in array required_cols loop
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = split_part(v, '.', 1) and column_name = split_part(v, '.', 2)) then
      problems := problems || format('Falta la columna %s', v);
    end if;
  end loop;

  -- 2) Restricciones CHECK de una sola columna: ¿admiten los valores que escribe TurnoFácil?
  for tbl, col in select split_part(k, '.', 1), split_part(k, '.', 2) from jsonb_object_keys(needed_values) k loop
    for c in
      select con.conname, pg_get_constraintdef(con.oid) as def, con.conkey
        from pg_constraint con
        join pg_class cl on cl.oid = con.conrelid
        join pg_namespace n on n.oid = cl.relnamespace
       where n.nspname = 'public' and cl.relname = tbl and con.contype = 'c'
         and exists (select 1 from pg_attribute a where a.attrelid = cl.oid and a.attname = col and a.attnum = any (con.conkey))
    loop
      if cardinality(c.conkey) > 1 then
        warnings := warnings || format('No se puede comprobar automáticamente la restricción %s.%s (varias columnas): %s', tbl, c.conname, c.def);
        continue;
      end if;
      expr := regexp_replace(c.def, '^CHECK \((.*)\)( NOT VALID)?$', '\1');
      for v in select jsonb_array_elements_text(needed_values -> (tbl || '.' || col)) loop
        begin
          execute format('select (%s)', regexp_replace(expr, '("?)\m' || col || '\M("?)', quote_literal(v), 'g')) into ok;
        exception when others then
          ok := null;
          warnings := warnings || format('No se pudo evaluar la restricción %s.%s: %s', tbl, c.conname, c.def);
        end;
        if ok is false then
          problems := problems || format('La restricción %s.%s no admite %s = %L (%s)', tbl, c.conname, col, v, c.def);
        end if;
      end loop;
    end loop;
  end loop;

  -- 3) Datos que impedirían crear índices únicos
  for r in select table_id, count(*) n from public.orders where status = 'open' group by table_id having count(*) > 1 loop
    problems := problems || format('La mesa %s tiene %s comandas abiertas a la vez (debe haber una como mucho)', r.table_id, r.n);
  end loop;
  for r in select restaurant_id, count(*) n from public.cash_shifts where closed_at is null group by restaurant_id having count(*) > 1 loop
    problems := problems || format('El local %s tiene %s turnos de caja abiertos (debe haber uno como mucho)', r.restaurant_id, r.n);
  end loop;

  -- 4) Valores de rol desconocidos (no bloquea: esos usuarios/empleados no tendrán acceso)
  for r in select distinct role from public.restaurant_members where role not in ('owner', 'manager', 'admin', 'waiter', 'kitchen') loop
    warnings := warnings || format('restaurant_members.role = %L no es un rol de TurnoFácil: esos usuarios no tendrán acceso', r.role);
  end loop;
  for r in select distinct role from public.staff_members where role not in ('owner', 'manager', 'waiter', 'kitchen') loop
    warnings := warnings || format('staff_members.role = %L no es un rol de TurnoFácil', r.role);
  end loop;
  if (select count(*) from public.staff_members where active and pin_hash !~ '^\$2[aby]\$') > 0 then
    warnings := warnings || format('%s empleados activos tienen el PIN en un formato que no es bcrypt: habrá que volver a ponerles el PIN desde Equipo',
                                   (select count(*) from public.staff_members where active and pin_hash !~ '^\$2[aby]\$'));
  end if;

  -- 5) Funciones con el mismo nombre
  for r in select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = any (new_functions) loop
    problems := problems || format('Ya existe una función public.%s', r.proname);
  end loop;

  -- 6) Políticas RLS existentes que dejan ver todo (no bloquea, pero hay que revisarlas)
  for r in select tablename, policyname, roles::text, qual from pg_policies
            where schemaname = 'public' and (qual = 'true' or with_check = 'true') loop
    warnings := warnings || format('La política %s.%s (%s) permite todas las filas: TurnoFácil no puede garantizar el aislamiento entre locales mientras exista',
                                   r.tablename, r.policyname, r.roles);
  end loop;

  foreach v in array warnings loop
    raise warning 'TurnoFácil · aviso: %', v;
  end loop;
  if cardinality(problems) > 0 then
    raise exception E'TurnoFácil · el esquema no es compatible; no se ha aplicado nada:\n  - %', array_to_string(problems, E'\n  - ');
  end if;
end;
$preflight$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Columnas nuevas en tablas existentes
-- ─────────────────────────────────────────────────────────────────────────────

-- Ajustes del local y email del dueño (recibe los códigos del QR de gerente).
alter table public.restaurants
  add column if not exists alert_minutes integer not null default 12 check (alert_minutes between 1 and 240),
  add column if not exists has_kitchen_display boolean not null default true,
  add column if not exists tip_split_mode text not null default 'hours' check (tip_split_mode in ('hours', 'weight', 'equal')),
  -- Carta QR en las mesas: off | menu (solo ver) | confirm (sala confirma) | direct (a cocina si la mesa está abierta).
  add column if not exists guest_ordering text not null default 'confirm' check (guest_ordering in ('off', 'menu', 'confirm', 'direct')),
  add column if not exists owner_email text check (owner_email is null or owner_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

-- Zonas: foto o plano de fondo (Storage, bucket floor-plans) y su opacidad.
alter table public.zones
  add column if not exists background_url text check (background_url is null or length(background_url) <= 1000),
  add column if not exists background_opacity integer not null default 60 check (background_opacity between 10 and 100);

-- Plano: estilo visual y archivo (las mesas con historial de comandas no se borran, se archivan).
alter table public.tables
  add column if not exists style text not null default 'standard'
    check (style in ('standard', 'wood', 'contrast', 'blue', 'green', 'terracotta', 'purple', 'grey', 'sand')),
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists archived_at timestamptz;

-- Líneas de comanda: producto de la carta y momento de envío (null = borrador en el móvil).
alter table public.order_items
  add column if not exists sent_at timestamptz;
-- Las líneas que ya existían estaban enviadas a barra/cocina.
update public.order_items set sent_at = created_at where sent_at is null;

-- Cobros: un cobro mixto son varias filas (una por método) con el mismo checkout_id.
alter table public.payments
  add column if not exists checkout_id uuid,
  add column if not exists table_label text,
  add column if not exists staff_id uuid references public.staff_members (id) on delete set null;
create index if not exists payments_cash_shift_idx on public.payments (restaurant_id, cash_shift_id);
create unique index if not exists payments_client_op_idx on public.payments (restaurant_id, client_op_id, method)
  where client_op_id is not null;

-- Caja de turno: modo de reparto de propinas con el que se cerró.
alter table public.cash_shifts
  add column if not exists tip_split_mode text check (tip_split_mode in ('hours', 'weight', 'equal')),
  add column if not exists closed_by uuid references auth.users (id) on delete set null;
create unique index if not exists cash_shifts_one_open_idx on public.cash_shifts (restaurant_id) where closed_at is null;

-- Cuadrante: detalle de la solicitud de cambio de turno (swap_requested ya existe).
alter table public.shifts
  add column if not exists swap_to_staff_id uuid references public.staff_members (id) on delete set null,
  add column if not exists swap_note text check (char_length(swap_note) <= 200),
  add column if not exists swap_requested_at timestamptz;

-- Comandas: una abierta por mesa como mucho.
create unique index if not exists orders_one_open_per_table_idx on public.orders (table_id) where status = 'open';

-- Fichajes hechos sin conexión (llegan con su hora real, sincronizados después).
alter table public.time_entries
  add column if not exists recorded_offline boolean not null default false;

-- Empleados: alta sin PIN (se pone después). '!' no coincide con ningún PIN.
alter table public.staff_members alter column pin_hash set default '!';

-- QR impresos (no caducan: expires_at = 'infinity') y su token para reimprimir.
alter table public.device_links
  add column if not exists kind text not null default 'temporary' check (kind in ('printed', 'temporary')),
  add column if not exists printed_token text,
  add column if not exists used_at timestamptz;
alter table public.device_links
  add constraint tf_device_links_printed_check
  check ((kind = 'printed') = (printed_token is not null) and (kind = 'printed') = (expires_at = 'infinity'::timestamptz)
         and (role <> 'manager' or kind = 'printed')) not valid; -- solo para filas nuevas: los enlaces que ya existían no se tocan
create unique index if not exists device_links_one_printed_per_role_idx
  on public.device_links (restaurant_id, role) where kind = 'printed' and revoked_at is null;

-- Dispositivos: sesión de Supabase Auth del dispositivo (anónima) y desbloqueo de gerente con PIN.
alter table public.bound_devices
  add column if not exists auth_user_id uuid unique references auth.users (id) on delete cascade,
  add column if not exists manager_unlocked_until timestamptz;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Tablas nuevas
-- ─────────────────────────────────────────────────────────────────────────────

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  category text not null check (category in ('drinks', 'tapas', 'food')),
  price_cents integer not null check (price_cents between 0 and 100000),
  station text not null check (station in ('bar', 'kitchen')),
  active boolean not null default true,
  sort_order integer not null default 0,
  -- Los 14 alérgenos de declaración obligatoria (Reglamento UE 1169/2011).
  allergens text[] not null default '{}' check (allergens <@ array['gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soy',
    'milk', 'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs']),
  -- Opciones y extras: [{id, name, min, max, options: [{id, name, priceCents}]}]
  modifier_groups jsonb not null default '[]' check (jsonb_typeof(modifier_groups) = 'array'),
  -- Tiempo por defecto (1 primeros, 2 segundos, 3 postres; null = sale al momento)
  course smallint check (course between 1 and 3),
  created_at timestamptz not null default now()
);
create unique index menu_items_unique_name_idx on public.menu_items (restaurant_id, category, lower(name));

alter table public.order_items
  add column if not exists menu_item_id uuid references public.menu_items (id) on delete set null,
  -- Opciones elegidas (copiadas con su nombre y precio) y alérgenos del producto al pedirlo.
  add column if not exists modifiers jsonb not null default '[]',
  add column if not exists allergens text[] not null default '{}',
  -- Tiempos: course (1-3 o null) y fired_at = cuándo se marchó a cocina (null = esperando «Marchar»).
  add column if not exists course smallint check (course between 1 and 3),
  add column if not exists fired_at timestamptz,
  add column if not exists served_at timestamptz,
  -- Invitación / anulación (solo gerente o con PIN de gerente, por adjust_order_line) y unidades ya cobradas.
  add column if not exists comp_reason text,
  add column if not exists void_reason text,
  add column if not exists voided_at timestamptz,
  add column if not exists adjusted_by_staff_id uuid references public.staff_members (id) on delete set null,
  add column if not exists paid_qty integer not null default 0 check (paid_qty >= 0);
update public.order_items set fired_at = sent_at where fired_at is null and sent_at is not null;

-- Comanda: comensales, descuento (con motivo) y lo ya cobrado si se divide la cuenta.
alter table public.orders
  add column if not exists guests integer check (guests between 1 and 99),
  add column if not exists discount_pct integer not null default 0 check (discount_pct between 0 and 100),
  add column if not exists discount_reason text,
  add column if not exists discount_by_staff_id uuid references public.staff_members (id) on delete set null,
  add column if not exists paid_cents integer not null default 0 check (paid_cents >= 0);

-- Reservas y lista de espera (kind 'walkin': llegan sin reservar y esperan mesa).
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  kind text not null default 'booking' check (kind in ('booking', 'walkin')),
  name text not null check (length(btrim(name)) between 1 and 60),
  phone text check (phone is null or length(phone) <= 20),
  party_size integer not null check (party_size between 1 and 60),
  starts_at timestamptz not null,
  duration_min integer not null default 90 check (duration_min between 30 and 360),
  table_ids uuid[] not null default '{}',
  note text check (note is null or length(note) <= 200),
  status text not null default 'booked' check (status in ('booked', 'waiting', 'seated', 'no_show', 'cancelled')),
  created_at timestamptz not null default now(),
  seated_at timestamptz
);
create index reservations_day_idx on public.reservations (restaurant_id, starts_at);

-- Carta QR: un token por mesa (lo que va impreso en la mesa). Solo por RPC.
create table public.table_menu_links (
  table_id uuid primary key references public.tables (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  token text not null unique check (length(token) >= 16),
  created_at timestamptz not null default now()
);

-- Pedidos y avisos que hace el cliente desde el QR de su mesa. Los escribe solo el servidor (RPC).
create table public.guest_requests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  table_id uuid not null references public.tables (id) on delete cascade,
  kind text not null check (kind in ('order', 'waiter', 'bill')),
  -- [{menuItemId, name, qty, unitPriceCents, modifiers, note}] con precios calculados en servidor.
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  note text check (note is null or length(note) <= 140),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'done')),
  client_op_id text check (client_op_id is null or length(client_op_id) <= 64),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);
create index guest_requests_table_idx on public.guest_requests (table_id, created_at desc);
create index guest_requests_pending_idx on public.guest_requests (restaurant_id) where status = 'pending';
create unique index guest_requests_op_idx on public.guest_requests (table_id, client_op_id) where client_op_id is not null;

create table public.tip_allocations (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  cash_shift_id uuid not null references public.cash_shifts (id) on delete cascade,
  staff_id uuid not null references public.staff_members (id) on delete cascade,
  share_cents integer not null check (share_cents >= 0),
  primary key (cash_shift_id, staff_id)
);

-- Pausas con su hora exacta (time_entries.break_minutes sigue llevando el total).
create table public.time_entry_breaks (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  time_entry_id uuid not null references public.time_entries (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index time_entry_breaks_entry_idx on public.time_entry_breaks (time_entry_id);

-- Solicitudes del QR de gerente (segunda barrera: código al email del dueño o aprobación).
create table public.manager_bind_requests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  device_link_id uuid not null references public.device_links (id) on delete cascade,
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

-- Correos pendientes (códigos de gerente). Los envía una Edge Function con la service_role.
create table public.email_outbox (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  to_email text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

-- Códigos de activación: los genera issue_activation_code con un contador (TF-ALTA-0001,
-- TF-ALTA-0002…) al cobrar la suscripción. Como un contador se adivina, cada código queda ligado
-- al email de quien contrata y solo sirve para dar de alta con ese email. Solo se guarda su hash.
create sequence public.tf_activation_code_seq;
create table public.activation_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  issued_to_email text check (issued_to_email is null or issued_to_email = lower(issued_to_email)),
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

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Funciones de permisos (rol del usuario actual en un local)
-- ─────────────────────────────────────────────────────────────────────────────

-- owner | manager | waiter | kitchen | null. Miembros con cuenta (restaurant_members;
-- 'admin' cuenta como gerente) o dispositivos vinculados por QR (bound_devices.auth_user_id).
-- Un dispositivo de gerente solo tiene permisos mientras está desbloqueado con PIN de gerente.
create function public.tf_role(p_restaurant_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case m.role when 'admin' then 'manager' else m.role end
       from public.restaurant_members m
      where m.restaurant_id = p_restaurant_id and m.user_id = auth.uid()
        and m.role in ('owner', 'manager', 'admin', 'waiter', 'kitchen')
      order by case m.role when 'owner' then 0 when 'admin' then 1 when 'manager' then 1 else 2 end
      limit 1),
    (select d.role from public.bound_devices d
      where d.restaurant_id = p_restaurant_id and d.auth_user_id = auth.uid() and d.revoked_at is null
        and (d.role <> 'manager' or d.manager_unlocked_until > now()))
  );
$$;

create function public.tf_is_member(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select public.tf_role(p_restaurant_id) is not null; $$;

create function public.tf_is_manager(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(public.tf_role(p_restaurant_id) in ('owner', 'manager'), false); $$;

-- Locales a los que tiene acceso la sesión actual (para elegir local al entrar).
create function public.tf_my_restaurants()
returns table (restaurant_id uuid, role text)
language sql stable security definer set search_path = ''
as $$
  select m.restaurant_id, case m.role when 'admin' then 'manager' else m.role end
    from public.restaurant_members m
   where m.user_id = auth.uid() and m.role in ('owner', 'manager', 'admin', 'waiter', 'kitchen')
  union
  select d.restaurant_id, d.role from public.bound_devices d
   where d.auth_user_id = auth.uid() and d.revoked_at is null;
$$;

create function public.tf_slugify(p_name text)
returns text language sql immutable set search_path = ''
as $$
  select trim(both '-' from regexp_replace(lower(translate(p_name,
    'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ', 'aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC')), '[^a-z0-9]+', '-', 'g'));
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Triggers de integridad
-- ─────────────────────────────────────────────────────────────────────────────

-- En sala solo se cambia el estado y el camarero de la mesa; el resto del plano es del gerente.
create function public.tf_tables_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.tf_is_manager(old.restaurant_id) and auth.uid() is not null then
    if (new.restaurant_id, new.zone_id, new.label, new.shape, new.style, new.seats,
        new.x_pct, new.y_pct, new.w_pct, new.h_pct, new.rotation_deg, new.archived_at) is distinct from
       (old.restaurant_id, old.zone_id, old.label, old.shape, old.style, old.seats,
        old.x_pct, old.y_pct, old.w_pct, old.h_pct, old.rotation_deg, old.archived_at) then
      raise exception 'Solo el gerente puede editar el plano' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger tf_tables_guard before update on public.tables
  for each row execute function public.tf_tables_guard();

-- Las líneas ya enviadas (sent_at) solo cambian de estado (pendiente ⇄ lista), salvo el gerente.
create function public.tf_order_items_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.sent_at is not null and not public.tf_is_manager(old.restaurant_id) then
      raise exception 'Solo el gerente puede anular líneas ya enviadas' using errcode = '42501';
    end if;
    return old;
  end if;
  -- Invitar, anular y cobrar solo por RPC (dejan motivo y quién lo hizo).
  if (new.comp_reason, new.void_reason, new.voided_at, new.paid_qty, new.adjusted_by_staff_id)
       is distinct from (old.comp_reason, old.void_reason, old.voided_at, old.paid_qty, old.adjusted_by_staff_id)
     and current_setting('tf.trusted', true) is distinct from 'on' then
    raise exception 'Las invitaciones y anulaciones se hacen desde la app (con motivo)' using errcode = '42501';
  end if;
  if old.sent_at is not null
     and (new.title, new.unit_price_cents, new.qty, new.menu_item_id, new.order_id, new.restaurant_id, new.sent_at,
          new.modifiers, new.course)
         is distinct from (old.title, old.unit_price_cents, old.qty, old.menu_item_id, old.order_id, old.restaurant_id, old.sent_at,
          old.modifiers, old.course)
     and not public.tf_is_manager(old.restaurant_id) then
    raise exception 'La línea ya se envió a barra/cocina' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger tf_order_items_guard before update or delete on public.order_items
  for each row execute function public.tf_order_items_guard();

-- Precio de una línea a partir de la carta (no se fía del cliente): nombre, precio + extras, estación,
-- alérgenos y tiempo. Valida las opciones (mín./máx. por grupo). La usan el trigger y los pedidos de clientes.
create function public.tf_price_line(p_restaurant_id uuid, p_menu_item_id uuid, p_picks jsonb, p_require_active boolean)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_item public.menu_items;
  v_group jsonb;
  v_opt jsonb;
  v_mods jsonb := '[]';
  v_extra integer := 0;
  v_n integer;
  v_picks jsonb := coalesce(p_picks, '[]');
begin
  select * into v_item from public.menu_items m where m.id = p_menu_item_id and m.restaurant_id = p_restaurant_id;
  if v_item.id is null or (p_require_active and not v_item.active) then
    raise exception 'Producto no disponible' using errcode = 'P0002';
  end if;
  if jsonb_typeof(v_picks) <> 'array' then
    raise exception 'Opciones no válidas' using errcode = '22023';
  end if;
  for v_group in select g from jsonb_array_elements(v_item.modifier_groups) g loop
    v_n := 0;
    for v_opt in select o from jsonb_array_elements(coalesce(v_group -> 'options', '[]')) o loop
      if exists (select 1 from jsonb_array_elements(v_picks) p
                  where p ->> 'groupId' = v_group ->> 'id' and p ->> 'optionId' = v_opt ->> 'id') then
        v_n := v_n + 1;
        v_extra := v_extra + coalesce((v_opt ->> 'priceCents')::integer, 0);
        v_mods := v_mods || jsonb_build_array(jsonb_build_object(
          'groupId', v_group ->> 'id', 'optionId', v_opt ->> 'id', 'groupName', v_group ->> 'name',
          'name', v_opt ->> 'name', 'priceCents', coalesce((v_opt ->> 'priceCents')::integer, 0)));
      end if;
    end loop;
    if v_n < coalesce((v_group ->> 'min')::integer, 0) or v_n > coalesce((v_group ->> 'max')::integer, 1) then
      raise exception 'Elige las opciones de «%» (%)', v_item.name, v_group ->> 'name' using errcode = '22023';
    end if;
  end loop;
  if jsonb_array_length(v_mods) <> jsonb_array_length(v_picks) then
    raise exception 'Opción no válida para «%»', v_item.name using errcode = '22023';
  end if;
  return jsonb_build_object('title', v_item.name, 'unitPriceCents', v_item.price_cents + v_extra, 'station', v_item.station,
                            'allergens', to_jsonb(v_item.allergens), 'modifiers', v_mods, 'course', v_item.course);
end;
$$;

create function public.tf_order_items_price()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v jsonb;
begin
  -- Sin usuario solo se calcula para pedidos de clientes (tf.guest); con tf.trusted, lo hace ya la RPC.
  if (auth.uid() is null and current_setting('tf.guest', true) is distinct from 'on')
     or current_setting('tf.trusted', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.comp_reason := null; new.void_reason := null; new.voided_at := null;
    new.adjusted_by_staff_id := null; new.paid_qty := 0;
  elsif new.menu_item_id is not distinct from old.menu_item_id and new.modifiers is not distinct from old.modifiers then
    -- Solo cambia cantidad/estado: se conserva lo copiado de la carta.
    new.title := old.title; new.unit_price_cents := old.unit_price_cents;
    new.station := old.station; new.allergens := old.allergens;
    return new;
  end if;

  if new.menu_item_id is null then
    if public.tf_is_manager(new.restaurant_id) then
      return new;
    end if;
    raise exception 'Producto no válido' using errcode = '22023';
  end if;
  v := public.tf_price_line(new.restaurant_id, new.menu_item_id, new.modifiers, tg_op = 'INSERT');
  new.title := v ->> 'title';
  new.unit_price_cents := (v ->> 'unitPriceCents')::integer;
  new.station := v ->> 'station';
  new.allergens := array(select jsonb_array_elements_text(v -> 'allergens'));
  new.modifiers := v -> 'modifiers';
  return new;
end;
$$;
create trigger tf_order_items_price before insert or update on public.order_items
  for each row execute function public.tf_order_items_price();

-- Descuento y lo cobrado de una comanda: solo por RPC.
create function public.tf_orders_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null or current_setting('tf.trusted', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.discount_pct := 0; new.discount_reason := null; new.discount_by_staff_id := null; new.paid_cents := 0;
  elsif (new.discount_pct, new.discount_reason, new.discount_by_staff_id, new.paid_cents)
        is distinct from (old.discount_pct, old.discount_reason, old.discount_by_staff_id, old.paid_cents) then
    raise exception 'El descuento se aplica desde la app (con motivo)' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger tf_orders_guard before insert or update on public.orders
  for each row execute function public.tf_orders_guard();

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. RLS (políticas nuevas con prefijo tf_; las existentes no se tocan)
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.restaurants enable row level security;
alter table public.restaurant_members enable row level security;
alter table public.zones enable row level security;
alter table public.tables enable row level security;
alter table public.table_groups enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.cash_shifts enable row level security;
alter table public.payments enable row level security;
alter table public.tip_allocations enable row level security;
alter table public.staff_members enable row level security;
alter table public.shifts enable row level security;
alter table public.time_entries enable row level security;
alter table public.time_entry_breaks enable row level security;
alter table public.time_entry_corrections enable row level security;
alter table public.device_links enable row level security;
alter table public.bound_devices enable row level security;
alter table public.manager_bind_requests enable row level security;
alter table public.pin_auth_attempts enable row level security;
alter table public.email_outbox enable row level security;
alter table public.activation_codes enable row level security;
alter table public.activation_attempts enable row level security;

create policy tf_restaurants_select on public.restaurants for select to authenticated using (public.tf_is_member(id));
create policy tf_restaurants_update on public.restaurants for update to authenticated
  using (public.tf_is_manager(id)) with check (public.tf_is_manager(id));
create policy tf_restaurant_members_select on public.restaurant_members for select to authenticated
  using (user_id = auth.uid() or public.tf_is_manager(restaurant_id));

create policy tf_zones_select on public.zones for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_zones_write on public.zones for all to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));
create policy tf_menu_items_select on public.menu_items for select to authenticated using (public.tf_is_member(restaurant_id));
alter table public.reservations enable row level security;
alter table public.table_menu_links enable row level security;
alter table public.guest_requests enable row level security;
-- La sala ve las peticiones de los clientes; nadie las escribe directamente (RPC).
create policy tf_guest_requests_select on public.guest_requests for select to authenticated using (public.tf_is_member(restaurant_id));
-- Sala y gerencia llevan las reservas (cocina también las ve para prever).
create policy tf_reservations_select on public.reservations for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_reservations_write on public.reservations for insert to authenticated
  with check (public.tf_role(restaurant_id) in ('owner', 'manager', 'waiter') and status in ('booked', 'waiting'));
create policy tf_reservations_update on public.reservations for update to authenticated
  using (public.tf_role(restaurant_id) in ('owner', 'manager', 'waiter'))
  with check (public.tf_role(restaurant_id) in ('owner', 'manager', 'waiter') and status <> 'seated');
create policy tf_menu_items_write on public.menu_items for all to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));

-- Plano: todo el equipo lee y cambia estados (el trigger limita qué columnas); altas solo gerente;
-- las bajas van por delete_floor_elements (archiva las mesas con historial).
create policy tf_tables_select on public.tables for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_tables_update on public.tables for update to authenticated
  using (public.tf_is_member(restaurant_id)) with check (public.tf_is_member(restaurant_id));
create policy tf_tables_insert on public.tables for insert to authenticated with check (public.tf_is_manager(restaurant_id));

create policy tf_table_groups_all on public.table_groups for all to authenticated
  using (public.tf_is_member(restaurant_id)) with check (public.tf_is_member(restaurant_id));
create policy tf_orders_select on public.orders for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_orders_insert on public.orders for insert to authenticated
  with check (public.tf_is_member(restaurant_id) and status = 'open');
create policy tf_orders_update on public.orders for update to authenticated
  using (public.tf_is_member(restaurant_id) and status = 'open')
  with check (public.tf_is_member(restaurant_id) and status = 'open'); -- el cierre va por checkout_table
create policy tf_order_items_all on public.order_items for all to authenticated
  using (public.tf_is_member(restaurant_id)) with check (public.tf_is_member(restaurant_id));

-- Cuadrante: todo el equipo lo ve; lo edita el gerente.
create policy tf_shifts_select on public.shifts for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_shifts_write on public.shifts for all to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));

create policy tf_staff_members_select on public.staff_members for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_staff_members_write on public.staff_members for all to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));

-- Caja y fichajes: lectura directa; las escrituras van por RPC.
create policy tf_cash_shifts_select on public.cash_shifts for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_payments_select on public.payments for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_tip_allocations_select on public.tip_allocations for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_time_entries_select on public.time_entries for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_time_entry_breaks_select on public.time_entry_breaks for select to authenticated using (public.tf_is_member(restaurant_id));
create policy tf_time_entry_corrections_select on public.time_entry_corrections for select to authenticated
  using (public.tf_is_member(restaurant_id));

-- QR y dispositivos (altas por RPC).
create policy tf_device_links_select on public.device_links for select to authenticated using (public.tf_is_manager(restaurant_id));
create policy tf_device_links_update on public.device_links for update to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));
create policy tf_bound_devices_select on public.bound_devices for select to authenticated
  using (public.tf_is_manager(restaurant_id) or auth_user_id = auth.uid());
create policy tf_bound_devices_update on public.bound_devices for update to authenticated
  using (public.tf_is_manager(restaurant_id)) with check (public.tf_is_manager(restaurant_id));
create policy tf_manager_bind_requests_select on public.manager_bind_requests for select to authenticated
  using (public.tf_is_manager(restaurant_id));

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Permisos por columna (los hashes de PIN y de tokens nunca salen del servidor)
-- ─────────────────────────────────────────────────────────────────────────────

revoke all on public.reservations from anon, authenticated;
grant select, insert, update on public.reservations to authenticated;
revoke all on public.menu_items, public.tip_allocations, public.time_entry_breaks, public.manager_bind_requests,
  public.email_outbox, public.activation_codes, public.activation_attempts from anon, authenticated;
revoke all on public.pin_auth_attempts, public.email_outbox, public.activation_codes, public.activation_attempts from authenticated;

grant select (id, name, slug, alert_minutes, has_kitchen_display, tip_split_mode, guest_ordering, created_at) on public.restaurants to authenticated;
grant update (name, alert_minutes, has_kitchen_display, tip_split_mode, guest_ordering) on public.restaurants to authenticated;
grant select on public.guest_requests to authenticated;
grant select (id, restaurant_id, user_id, role, created_at) on public.restaurant_members to authenticated;
grant select, insert, update, delete on public.zones to authenticated;
grant select, insert, update, delete on public.menu_items to authenticated;
grant select, insert, update on public.tables to authenticated;
grant select, insert, update, delete on public.table_groups to authenticated;
grant select, insert, update on public.orders to authenticated;
grant select, insert, update, delete on public.order_items to authenticated;
grant select, insert, update, delete on public.shifts to authenticated;
grant select (id, restaurant_id, user_id, full_name, role, active, hourly_tip_weight, created_at) on public.staff_members to authenticated;
grant insert (restaurant_id, full_name, role, active, hourly_tip_weight) on public.staff_members to authenticated;
grant update (full_name, role, active, hourly_tip_weight) on public.staff_members to authenticated;
grant select on public.cash_shifts, public.payments, public.tip_allocations, public.time_entries,
  public.time_entry_breaks, public.time_entry_corrections to authenticated;
grant select (id, restaurant_id, role, label, kind, expires_at, revoked_at, used_at, created_by, created_at)
  on public.device_links to authenticated;
grant update (label, revoked_at) on public.device_links to authenticated;
grant select (id, restaurant_id, device_link_id, role, device_label, last_seen_at, revoked_at, created_at,
              battery_level, battery_charging, is_online, auth_user_id, manager_unlocked_until)
  on public.bound_devices to authenticated;
grant update (device_label, revoked_at) on public.bound_devices to authenticated;
grant select (id, restaurant_id, label, status, sent_to, created_at, expires_at) on public.manager_bind_requests to authenticated;

-- Cobros agrupados: un cobro mixto son varias filas de payments con el mismo checkout_id.
-- security_invoker: respeta la RLS de payments para quien consulta.
create view public.tf_checkouts with (security_invoker = true) as
  select coalesce(p.checkout_id, p.id) as id,
         p.restaurant_id,
         p.cash_shift_id as shift_id,
         p.order_id,
         coalesce(max(p.table_label), max(t.label)) as table_label,
         case when count(*) > 1 then 'mixed' else min(p.method) end as method,
         (sum(p.amount_cents) - sum(p.tip_cents))::integer as subtotal_cents,
         sum(p.tip_cents)::integer as tip_cents,
         coalesce(sum(p.amount_cents) filter (where p.method = 'card'), 0)::integer as card_cents,
         coalesce(sum(p.amount_cents) filter (where p.method = 'cash'), 0)::integer as cash_cents,
         sum(p.amount_cents)::integer as total_cents,
         (array_agg(p.staff_id order by p.created_at) filter (where p.staff_id is not null))[1] as staff_id,
         min(p.created_at) as paid_at
    from public.payments p
    left join public.orders o on o.id = p.order_id
    left join public.tables t on t.id = o.table_id
   group by coalesce(p.checkout_id, p.id), p.restaurant_id, p.cash_shift_id, p.order_id;
revoke all on public.tf_checkouts from anon, authenticated;
grant select on public.tf_checkouts to authenticated;

-- El envío de correos (Edge Function con service_role) y la generación de códigos de activación.
grant select, update (sent_at) on public.email_outbox to service_role;
grant select, insert, update on public.activation_codes to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Funciones RPC (operaciones sensibles: siempre en servidor)
-- ─────────────────────────────────────────────────────────────────────────────

-- Revoca los dispositivos activos vinculados con esos enlaces y devuelve sus ids. Interna.
create function public.tf_revoke_devices_of_links(p_link_ids uuid[])
returns uuid[]
language sql
security definer
set search_path = ''
as $$
  with revoked as (
    update public.bound_devices set revoked_at = now(), manager_unlocked_until = null
     where device_link_id = any (p_link_ids) and revoked_at is null
    returning id
  )
  select coalesce(array_agg(id), '{}') from revoked;
$$;

-- Renueva el QR impreso de un rol: invalida el anterior y, si se pide, desconecta
-- los dispositivos que entraron con QR impresos anteriores.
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
  -- Las solicitudes de gerente pendientes del QR anterior dejan de valer.
  update public.manager_bind_requests q set status = 'rejected'
   where q.device_link_id = any (v_previous) and q.status = 'pending';
  if p_revoke_devices then
    v_revoked_devices := public.tf_revoke_devices_of_links(v_previous);
  end if;
  return query
    insert into public.device_links (restaurant_id, role, label, kind, token_hash, printed_token, expires_at, created_by)
    values (p_restaurant_id, p_role,
            case p_role when 'kitchen' then 'QR Cocina / Barra' when 'manager' then 'QR Gerente' else 'QR Sala' end,
            'printed', encode(extensions.digest(v_token, 'sha256'), 'hex'), v_token, 'infinity', auth.uid())
    returning device_links.id, v_token, device_links.created_at, v_revoked_links, v_revoked_devices;
end;
$$;

-- Alta de un local con código de activación de un solo uso (ligado al pago de la suscripción).
-- Quien lo canjea (sesión con email) queda como owner y su email recibe los códigos del QR de
-- gerente. Crea zonas base, caja abierta, la ficha del dueño con su PIN y los 3 QR impresos.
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
  v_slug text;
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
  if coalesce(p_manager_pin, '') !~ '^\d{4}$' or p_manager_pin = any (array[
       '0000','1111','2222','3333','4444','5555','6666','7777','8888','9999',
       '0123','1234','2345','3456','4567','5678','6789','9876','8765','7654','6543','5432','4321','3210']) then
    raise exception 'PIN demasiado fácil (evita 1111 o 1234)' using errcode = '22023';
  end if;

  select * into v_code from public.activation_codes
   where code_hash = encode(extensions.digest(upper(btrim(coalesce(p_code, ''))), 'sha256'), 'hex')
   for update;
  if v_code.id is null or v_code.used_at is not null or (v_code.expires_at is not null and v_code.expires_at <= now())
     or (v_code.issued_to_email is not null and v_code.issued_to_email <> v_email) then
    insert into public.activation_attempts (auth_user_id, success) values (auth.uid(), false);
    return jsonb_build_object('ok', false, 'error',
      case when v_code.used_at is not null then 'Este código ya se ha usado para dar de alta un local.'
           when v_code.id is not null and v_code.expires_at <= now() then 'Este código ha caducado. Escríbenos y te enviamos otro.'
           when v_code.id is not null then 'Este código es para otro email: entra con el email con el que contrataste.'
           else 'Código de activación no válido. Revisa el email de bienvenida o escríbenos.' end);
  end if;

  v_slug := coalesce(nullif(public.tf_slugify(p_name), ''), 'local');
  if exists (select 1 from public.restaurants r where r.slug = v_slug) then
    v_slug := v_slug || '-' || substr(encode(extensions.gen_random_bytes(3), 'hex'), 1, 5);
  end if;
  insert into public.restaurants (name, slug, owner_email) values (btrim(p_name), v_slug, v_email) returning id into v_id;
  insert into public.restaurant_members (restaurant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.zones (restaurant_id, name, sort_order) values (v_id, 'Salón Interior', 0), (v_id, 'Terraza', 1);
  insert into public.cash_shifts (restaurant_id) values (v_id);
  insert into public.staff_members (restaurant_id, user_id, full_name, role, pin_hash)
  values (v_id, auth.uid(), btrim(p_owner_name), 'owner', extensions.crypt(p_manager_pin, extensions.gen_salt('bf', 8)))
  returning id into v_owner;
  foreach v_role in array array['waiter', 'kitchen', 'manager'] loop
    perform public.rotate_printed_link(v_id, v_role, false);
  end loop;
  update public.activation_codes set used_at = now(), used_by = auth.uid(), restaurant_id = v_id where id = v_code.id;
  insert into public.activation_attempts (auth_user_id, success) values (auth.uid(), true);
  return jsonb_build_object('ok', true, 'restaurant_id', v_id, 'owner_staff_id', v_owner);
end;
$$;

-- Emite el siguiente código del contador para el email que ha contratado. Solo service_role
-- (lo llama el cobro de la suscripción). El código en claro solo se devuelve aquí, para enviarlo.
create function public.issue_activation_code(p_email text, p_note text default null, p_valid_days integer default 60)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Email no válido' using errcode = '22023';
  end if;
  v_code := 'TF-ALTA-' || lpad(nextval('public.tf_activation_code_seq')::text, 4, '0');
  insert into public.activation_codes (code_hash, issued_to_email, note, expires_at)
  values (encode(extensions.digest(v_code, 'sha256'), 'hex'), lower(btrim(p_email)), p_note,
          case when p_valid_days is null then null else now() + make_interval(days => p_valid_days) end);
  return v_code;
end;
$$;

-- PIN de 4 dígitos comprobado contra el hash (bcrypt) en servidor. Bloqueo tras 5 fallos
-- seguidos en 15 minutos por sesión (registro en pin_auth_attempts). Con p_manager_only solo
-- vale el PIN de un gerente/dueño; en un dispositivo de gerente lo desbloquea 12 horas.
-- Los fallos no hacen raise para que el intento quede registrado.
create function public.verify_staff_pin(p_restaurant_id uuid, p_pin text, p_manager_only boolean default false)
returns table (id uuid, full_name text, role text, hourly_tip_weight numeric, active boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device public.bound_devices;
  v_last_ok timestamptz;
  v_failures integer;
  v_staff public.staff_members;
begin
  if auth.uid() is null then
    raise exception 'Sin acceso a este local' using errcode = '42501';
  end if;
  select * into v_device from public.bound_devices d
   where d.restaurant_id = p_restaurant_id and d.auth_user_id = auth.uid() and d.revoked_at is null;
  if not public.tf_is_member(p_restaurant_id) and v_device.id is null then
    raise exception 'Sin acceso a este local' using errcode = '42501';
  end if;

  select max(a.created_at) into v_last_ok from public.pin_auth_attempts a
   where a.actor_user_id = auth.uid() and a.device_key = 'turnofacil' and a.success;
  select count(*) into v_failures from public.pin_auth_attempts a
   where a.actor_user_id = auth.uid() and a.device_key = 'turnofacil' and not a.success
     and a.created_at > greatest(coalesce(v_last_ok, '-infinity'), now() - interval '15 minutes');
  if v_failures >= 5 then
    raise exception 'Demasiados PIN incorrectos. Prueba de nuevo en unos minutos.' using errcode = '42501';
  end if;

  if coalesce(p_pin, '') ~ '^\d{4}$' then
    select * into v_staff from public.staff_members s
     where s.restaurant_id = p_restaurant_id
       and s.active
       and s.pin_hash ~ '^\$2[aby]\$'
       and s.pin_hash = extensions.crypt(p_pin, s.pin_hash)
       and (not p_manager_only or s.role in ('owner', 'manager'))
     limit 1;
  end if;

  insert into public.pin_auth_attempts (restaurant_id, actor_user_id, device_key, success, reason)
  values (p_restaurant_id, auth.uid(), 'turnofacil', v_staff.id is not null,
          case when v_staff.id is not null then 'pin_ok' else 'pin_incorrecto' end);
  if v_staff.id is null then
    return;
  end if;

  if v_device.role = 'manager' and v_staff.role in ('owner', 'manager') then
    update public.bound_devices d set manager_unlocked_until = now() + interval '12 hours' where d.id = v_device.id;
  end if;
  return query select v_staff.id, v_staff.full_name, v_staff.role, v_staff.hourly_tip_weight, v_staff.active;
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
  select s.restaurant_id into v_restaurant_id from public.staff_members s where s.id = p_staff_id;
  if v_restaurant_id is null or not public.tf_is_manager(v_restaurant_id) then
    raise exception 'Solo el gerente puede cambiar PINs' using errcode = '42501';
  end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' then
    raise exception 'El PIN debe tener 4 dígitos' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.staff_members s
     where s.restaurant_id = v_restaurant_id and s.id <> p_staff_id and s.active
       and s.pin_hash ~ '^\$2[aby]\$' and s.pin_hash = extensions.crypt(p_pin, s.pin_hash)
  ) then
    raise exception 'Ese PIN ya lo usa otra persona del equipo' using errcode = '23505';
  end if;
  update public.staff_members set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)) where id = p_staff_id;
end;
$$;

-- Fichaje sobre sesiones (time_entries: entrada, salida y minutos de pausa) con la hora exacta
-- de cada pausa en time_entry_breaks. Valida la secuencia entrada → pausa/reanudar → salida.
-- p_at: hora real de un fichaje hecho sin conexión (cola offline). Se acepta hasta 12 h atrás,
-- nunca en el futuro ni antes del fichaje anterior, y la sesión queda marcada (recorded_offline).
-- Devuelve el evento: {id, staff_id, action, at}.
create function public.clock_staff(p_staff_id uuid, p_action text, p_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant_id uuid;
  v_entry public.time_entries;
  v_break public.time_entry_breaks;
  v_last text;
  v_now timestamptz := least(coalesce(p_at, now()), now());
  v_offline boolean := p_at is not null and p_at < now() - interval '1 minute';
  v_event_id text;
begin
  select s.restaurant_id into v_restaurant_id from public.staff_members s where s.id = p_staff_id and s.active;
  if v_restaurant_id is null or not public.tf_is_member(v_restaurant_id) then
    raise exception 'Empleado no encontrado' using errcode = 'P0002';
  end if;
  select * into v_entry from public.time_entries e
   where e.staff_id = p_staff_id and e.clock_out is null
   order by e.clock_in desc limit 1
   for update;
  v_last := case when v_entry.id is null then 'out' when v_entry.paused_at is not null then 'pause' else 'in' end;
  if not (
       (v_last = 'out' and p_action = 'in')
    or (v_last = 'in' and p_action in ('pause', 'out'))
    or (v_last = 'pause' and p_action in ('resume', 'out'))
  ) then
    raise exception 'No se puede fichar "%" ahora (estado: %)', p_action, v_last using errcode = 'P0001';
  end if;
  if p_at is not null and (p_at > now() + interval '2 minutes' or p_at < now() - interval '12 hours') then
    raise exception 'La hora del fichaje no es válida (máximo 12 horas atrás)' using errcode = '22023';
  end if;
  if v_entry.id is not null and v_now < greatest(v_entry.clock_in, coalesce(v_entry.paused_at, '-infinity'),
       coalesce((select max(b.ended_at) from public.time_entry_breaks b where b.time_entry_id = v_entry.id), '-infinity')) then
    raise exception 'El fichaje es anterior al último registrado' using errcode = '22023';
  end if;

  if v_offline and v_entry.id is not null then
    update public.time_entries set recorded_offline = true where id = v_entry.id;
  end if;
  if p_action = 'in' then
    if v_now < coalesce((select max(e.clock_out) from public.time_entries e where e.staff_id = p_staff_id), '-infinity') then
      raise exception 'El fichaje es anterior al último registrado' using errcode = '22023';
    end if;
    insert into public.time_entries (restaurant_id, staff_id, clock_in, source, recorded_offline)
    values (v_restaurant_id, p_staff_id, v_now, 'pin', v_offline) returning * into v_entry;
    v_event_id := v_entry.id || ':in';
  elsif p_action = 'pause' then
    update public.time_entries set paused_at = v_now where id = v_entry.id;
    insert into public.time_entry_breaks (restaurant_id, time_entry_id, started_at)
    values (v_restaurant_id, v_entry.id, v_now) returning * into v_break;
    v_event_id := v_break.id || ':pause';
  else
    if v_last = 'pause' then
      update public.time_entries
         set break_minutes = break_minutes + round(extract(epoch from v_now - paused_at) / 60)::integer,
             paused_at = null
       where id = v_entry.id;
      update public.time_entry_breaks b set ended_at = v_now
       where b.time_entry_id = v_entry.id and b.ended_at is null
      returning * into v_break;
    end if;
    if p_action = 'resume' then
      v_event_id := coalesce(v_break.id::text, v_entry.id::text) || ':resume';
    else
      update public.time_entries set clock_out = v_now where id = v_entry.id;
      v_event_id := v_entry.id || ':out';
    end if;
  end if;
  return jsonb_build_object('id', v_event_id, 'staff_id', p_staff_id, 'action', p_action, 'at', v_now);
end;
$$;

-- Caja abierta del local (la crea si no existe).
create function public.current_shift(p_restaurant_id uuid)
returns public.cash_shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.cash_shifts;
begin
  if not public.tf_is_member(p_restaurant_id) then
    raise exception 'Sin acceso a este local' using errcode = '42501';
  end if;
  select * into v_shift from public.cash_shifts c where c.restaurant_id = p_restaurant_id and c.closed_at is null;
  if v_shift.id is null then
    insert into public.cash_shifts (restaurant_id) values (p_restaurant_id) on conflict do nothing;
    select * into v_shift from public.cash_shifts c where c.restaurant_id = p_restaurant_id and c.closed_at is null;
  end if;
  return v_shift;
end;
$$;

-- ¿Puede hacer esto un gerente? Sí si la sesión es de gerente, o si se teclea un PIN de gerente
-- (un camarero llama al encargado, que pone su PIN en ese móvil). Devuelve el staff_id que autoriza,
-- o null si el PIN no vale: quien llama no debe lanzar error, para que el intento fallido quede registrado.
create function public.tf_manager_ok(p_restaurant_id uuid, p_pin text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_pin is not null and p_pin <> '' then
    select v.id into v_id from public.verify_staff_pin(p_restaurant_id, p_pin, true) v;
    return v_id;
  end if;
  if public.tf_is_manager(p_restaurant_id) then
    return '00000000-0000-0000-0000-000000000000';
  end if;
  raise exception 'Hace falta el PIN de un gerente' using errcode = '42501';
end;
$$;

-- Invitar / quitar invitación / anular una línea (con motivo). Devuelve 'ok' o 'bad_pin'.
create function public.adjust_order_line(p_line_id uuid, p_action text, p_reason text, p_manager_pin text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.order_items;
  v_order public.orders;
  v_by uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_line from public.order_items i where i.id = p_line_id;
  if v_line.id is null or not public.tf_is_member(v_line.restaurant_id) then
    raise exception 'Línea no encontrada' using errcode = 'P0002';
  end if;
  if p_action not in ('comp', 'uncomp', 'void') then
    raise exception 'Acción no válida' using errcode = '22023';
  end if;
  if p_action <> 'uncomp' and length(v_reason) < 3 then
    raise exception 'Escribe el motivo' using errcode = '22023';
  end if;
  v_by := public.tf_manager_ok(v_line.restaurant_id, p_manager_pin);
  if v_by is null then
    return 'bad_pin';
  end if;
  select * into v_order from public.orders o where o.id = v_line.order_id for update;
  if v_order.status <> 'open' then
    raise exception 'La comanda ya está cerrada' using errcode = 'P0001';
  end if;
  if v_line.void_reason is not null then
    raise exception 'La línea ya está anulada' using errcode = 'P0001';
  end if;
  if v_line.paid_qty > 0 then
    raise exception 'Esa línea ya está cobrada en parte' using errcode = 'P0001';
  end if;
  if p_action = 'void' and v_line.sent_at is null then
    raise exception 'Lo que no se ha enviado se quita sin más' using errcode = '22023';
  end if;

  perform set_config('tf.trusted', 'on', true);
  update public.order_items set
    comp_reason = case p_action when 'comp' then v_reason when 'uncomp' then null else comp_reason end,
    void_reason = case when p_action = 'void' then v_reason else void_reason end,
    voided_at = case when p_action = 'void' then now() else voided_at end,
    adjusted_by_staff_id = nullif(v_by, '00000000-0000-0000-0000-000000000000')
  where id = p_line_id;
  perform set_config('tf.trusted', 'off', true);
  return 'ok';
end;
$$;

-- Descuento en % sobre la comanda de una mesa (con motivo). Devuelve 'ok' o 'bad_pin'.
create function public.set_order_discount(p_table_id uuid, p_pct integer, p_reason text, p_manager_pin text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables;
  v_order public.orders;
  v_by uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_table from public.tables t where t.id = p_table_id;
  if v_table.id is null or not public.tf_is_member(v_table.restaurant_id) then
    raise exception 'Mesa no encontrada' using errcode = 'P0002';
  end if;
  if p_pct is null or p_pct < 0 or p_pct > 100 then
    raise exception 'Descuento no válido' using errcode = '22023';
  end if;
  if p_pct > 0 and length(v_reason) < 3 then
    raise exception 'Escribe el motivo' using errcode = '22023';
  end if;
  v_by := public.tf_manager_ok(v_table.restaurant_id, p_manager_pin);
  if v_by is null then
    return 'bad_pin';
  end if;
  select * into v_order from public.orders o where o.table_id = p_table_id and o.status = 'open' for update;
  if v_order.id is null then
    raise exception 'La mesa no tiene comanda' using errcode = 'P0002';
  end if;
  if v_order.paid_cents > 0 then
    raise exception 'La cuenta ya está cobrada en parte' using errcode = 'P0001';
  end if;
  perform set_config('tf.trusted', 'on', true);
  update public.orders set
    discount_pct = p_pct,
    discount_reason = case when p_pct > 0 then v_reason end,
    discount_by_staff_id = case when p_pct > 0 then nullif(v_by, '00000000-0000-0000-0000-000000000000') end,
    updated_at = now()
  where id = v_order.id;
  perform set_config('tf.trusted', 'off', true);
  return 'ok';
end;
$$;

-- Sentar una reserva (o a alguien de la lista de espera): mesa ocupada con la comanda abierta y los
-- comensales anotados. Atómico, para que dos camareros no sienten a dos grupos en la misma mesa.
create function public.seat_reservation(p_reservation_id uuid, p_table_id uuid)
returns public.reservations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res public.reservations;
  v_table public.tables;
begin
  select * into v_res from public.reservations r where r.id = p_reservation_id for update;
  if v_res.id is null or coalesce(public.tf_role(v_res.restaurant_id), '') not in ('owner', 'manager', 'waiter') then
    raise exception 'Reserva no encontrada' using errcode = 'P0002';
  end if;
  if v_res.status not in ('booked', 'waiting') then
    raise exception 'Esta reserva ya no está pendiente' using errcode = 'P0001';
  end if;
  select * into v_table from public.tables t
   where t.id = p_table_id and t.restaurant_id = v_res.restaurant_id and t.archived_at is null for update;
  if v_table.id is null or v_table.shape not in ('square', 'rect', 'circle', 'bar') then
    raise exception 'Elige una mesa' using errcode = '22023';
  end if;
  if v_table.status in ('occupied', 'bill_requested')
     or exists (select 1 from public.orders o where o.table_id = p_table_id and o.status = 'open') then
    raise exception 'La mesa % está ocupada', v_table.label using errcode = 'P0001';
  end if;
  insert into public.orders (restaurant_id, table_id, guests) values (v_res.restaurant_id, p_table_id, least(v_res.party_size, 99));
  update public.tables set status = 'occupied' where id = p_table_id;
  update public.reservations set status = 'seated', seated_at = now(),
         table_ids = case when p_table_id = any (table_ids) then table_ids else array[p_table_id] end
   where id = p_reservation_id
  returning * into v_res;
  return v_res;
end;
$$;

-- ─── Carta QR en las mesas ───────────────────────────────────────────────────
-- El cliente (sin cuenta: rol anon) solo llega a estas RPC con el token del QR de su mesa. Ve la carta
-- disponible y, según restaurants.guest_ordering, pide, llama al camarero o pide la cuenta. Los precios
-- los calcula el servidor; hay límites por mesa contra pedidos de broma.

-- Mesa del token (bloqueada para serializar las peticiones de esa mesa) o error si el QR no vale.
create function public.tf_guest_table(p_token text)
returns public.tables
language plpgsql
set search_path = ''
as $$
declare
  v_table public.tables;
begin
  select t.* into v_table
    from public.table_menu_links l
    join public.tables t on t.id = l.table_id and t.restaurant_id = l.restaurant_id
   where l.token = p_token and t.archived_at is null and t.shape in ('square', 'rect', 'circle', 'bar')
   for update of t;
  if v_table.id is null then
    raise exception 'Este QR ya no es válido. Pide la carta al camarero.' using errcode = 'P0002';
  end if;
  if (select r.guest_ordering from public.restaurants r where r.id = v_table.restaurant_id) = 'off' then
    raise exception 'La carta digital no está disponible en este local.' using errcode = '42501';
  end if;
  return v_table;
end;
$$;

-- Pasa un pedido de cliente a la comanda de la mesa, ya enviado: primeros (o sin tiempo) salen ya,
-- segundos y postres esperan a «Marchar»; sin pantalla en cocina, todo sale y queda listo.
create function public.tf_apply_guest_order(p_request public.guest_requests, p_staff_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_kds boolean;
  v_item jsonb;
  v_course smallint;
begin
  select r.has_kitchen_display into v_kds from public.restaurants r where r.id = p_request.restaurant_id;
  select o.id into v_order_id from public.orders o where o.table_id = p_request.table_id and o.status = 'open';
  if v_order_id is null then
    insert into public.orders (restaurant_id, table_id, opened_by_staff_id)
    values (p_request.restaurant_id, p_request.table_id, p_staff_id) returning id into v_order_id;
  end if;
  update public.tables set status = 'occupied' where id = p_request.table_id and status in ('free', 'cleaning');
  -- El trigger de precio vuelve a calcular cada línea desde la carta de ahora (también sin usuario).
  perform set_config('tf.guest', 'on', true);
  for v_item in select i from jsonb_array_elements(p_request.items) i loop
    select m.course into v_course from public.menu_items m where m.id = (v_item ->> 'menuItemId')::uuid;
    insert into public.order_items (restaurant_id, order_id, menu_item_id, title, unit_price_cents, qty, station, notes,
                                    modifiers, course, status, sent_at, fired_at, ready_at)
    values (p_request.restaurant_id, v_order_id, (v_item ->> 'menuItemId')::uuid, v_item ->> 'name',
            (v_item ->> 'unitPriceCents')::integer, (v_item ->> 'qty')::integer, 'bar', coalesce(v_item ->> 'note', ''),
            coalesce(v_item -> 'modifiers', '[]'), v_course,
            case when v_kds then 'pending' else 'ready' end, now(),
            case when not v_kds or v_course is null or v_course = 1 then now() end,
            case when v_kds then null else now() end);
  end loop;
  perform set_config('tf.guest', 'off', true);
end;
$$;

create function public.guest_menu(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables;
begin
  v_table := public.tf_guest_table(p_token);
  return jsonb_build_object(
    'restaurantName', (select r.name from public.restaurants r where r.id = v_table.restaurant_id),
    'tableLabel', v_table.label,
    'mode', (select r.guest_ordering from public.restaurants r where r.id = v_table.restaurant_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'category', m.category, 'priceCents', m.price_cents, 'station', m.station,
        'active', true, 'sortOrder', m.sort_order, 'allergens', to_jsonb(m.allergens),
        'modifierGroups', m.modifier_groups, 'course', m.course) order by m.category, m.sort_order, m.name)
      from public.menu_items m where m.restaurant_id = v_table.restaurant_id and m.active), '[]'));
end;
$$;

-- Límites por mesa: 8 peticiones cada 10 min y 3 pedidos sin confirmar a la vez.
create function public.tf_guest_rate_check(p_table_id uuid, p_kind text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.guest_requests g where g.table_id = p_table_id and g.created_at > now() - interval '10 minutes') >= 8 then
    raise exception 'Demasiadas peticiones seguidas desde esta mesa. Avisa al camarero.' using errcode = 'P0001';
  end if;
  if p_kind = 'order' and (select count(*) from public.guest_requests g
                            where g.table_id = p_table_id and g.kind = 'order' and g.status = 'pending') >= 3 then
    raise exception 'Hay pedidos sin confirmar en esta mesa: espera a que el camarero los vea.' using errcode = 'P0001';
  end if;
end;
$$;

-- p_items: [{menuItemId, qty, modifiers: [{groupId, optionId}], note}]. Devuelve {requestId, status}.
create function public.guest_submit_order(p_token text, p_items jsonb, p_note text, p_client_op_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables;
  v_mode text;
  v_req public.guest_requests;
  v_in jsonb;
  v_line jsonb;
  v_items jsonb := '[]';
  v_units integer := 0;
  v_qty integer;
  v_note text;
begin
  v_table := public.tf_guest_table(p_token);
  if p_client_op_id is not null then
    select * into v_req from public.guest_requests g where g.table_id = v_table.id and g.client_op_id = p_client_op_id;
    if v_req.id is not null then
      return jsonb_build_object('requestId', v_req.id, 'status', case when v_req.status = 'accepted' then 'accepted' else 'pending' end);
    end if;
  end if;
  select r.guest_ordering into v_mode from public.restaurants r where r.id = v_table.restaurant_id;
  if v_mode not in ('confirm', 'direct') then
    raise exception 'En este local se pide al camarero.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido está vacío' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 20 then
    raise exception 'Como mucho 20 productos distintos por pedido' using errcode = '22023';
  end if;
  if length(coalesce(p_note, '')) > 140 then
    raise exception 'La nota es demasiado larga (máx. 140)' using errcode = '22023';
  end if;
  for v_in in select i from jsonb_array_elements(p_items) i loop
    v_qty := case when jsonb_typeof(v_in -> 'qty') = 'number' then (v_in ->> 'qty')::numeric::integer end;
    if v_qty is null or v_qty < 1 or v_qty > 10 or (v_in ->> 'qty')::numeric <> v_qty then
      raise exception 'Cantidad no válida (máx. 10 de cada)' using errcode = '22023';
    end if;
    v_note := nullif(btrim(coalesce(v_in ->> 'note', '')), '');
    if length(coalesce(v_note, '')) > 140 then
      raise exception 'Nota demasiado larga' using errcode = '22023';
    end if;
    begin
      v_line := public.tf_price_line(v_table.restaurant_id, (v_in ->> 'menuItemId')::uuid,
                                     coalesce(v_in -> 'modifiers', '[]'), true);
    exception when invalid_text_representation then
      raise exception 'Algún producto ya no está disponible' using errcode = 'P0002';
    end;
    v_units := v_units + v_qty;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'menuItemId', v_in ->> 'menuItemId', 'name', v_line ->> 'title', 'qty', v_qty,
      'unitPriceCents', (v_line ->> 'unitPriceCents')::integer, 'modifiers', v_line -> 'modifiers', 'note', v_note));
  end loop;
  if v_units > 30 then
    raise exception 'Como mucho 30 unidades por pedido: pide el resto al camarero' using errcode = '22023';
  end if;
  perform public.tf_guest_rate_check(v_table.id, 'order');

  insert into public.guest_requests (restaurant_id, table_id, kind, items, note, client_op_id)
  values (v_table.restaurant_id, v_table.id, 'order', v_items, nullif(btrim(coalesce(p_note, '')), ''), p_client_op_id)
  returning * into v_req;
  -- Directo a cocina solo si un camarero ya abrió la mesa; si no, lo confirma sala.
  if v_mode = 'direct' and exists (select 1 from public.orders o where o.table_id = v_table.id and o.status = 'open') then
    perform public.tf_apply_guest_order(v_req, null);
    update public.guest_requests set status = 'accepted', resolved_at = now() where id = v_req.id returning * into v_req;
  end if;
  return jsonb_build_object('requestId', v_req.id, 'status', case when v_req.status = 'accepted' then 'accepted' else 'pending' end);
end;
$$;

create function public.guest_call(p_token text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables;
begin
  if p_kind not in ('waiter', 'bill') then
    raise exception 'Petición no válida' using errcode = '22023';
  end if;
  v_table := public.tf_guest_table(p_token);
  if exists (select 1 from public.guest_requests g where g.table_id = v_table.id and g.kind = p_kind and g.status = 'pending') then
    return;
  end if;
  perform public.tf_guest_rate_check(v_table.id, p_kind);
  insert into public.guest_requests (restaurant_id, table_id, kind) values (v_table.restaurant_id, v_table.id, p_kind);
  if p_kind = 'bill' then
    update public.tables set status = 'bill_requested' where id = v_table.id and status = 'occupied';
  end if;
end;
$$;

create function public.guest_request_status(p_token text, p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables;
begin
  if cardinality(p_ids) > 20 then
    raise exception 'Demasiadas consultas' using errcode = '22023';
  end if;
  v_table := public.tf_guest_table(p_token);
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'status', g.status))
                     from public.guest_requests g where g.table_id = v_table.id and g.id = any (p_ids)), '[]');
end;
$$;

-- Sala atiende: accept (pasa a la comanda y se envía), reject, done (avisos de camarero/cuenta).
create function public.resolve_guest_request(p_request_id uuid, p_action text, p_staff_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.guest_requests;
begin
  select * into v_req from public.guest_requests g where g.id = p_request_id for update;
  if v_req.id is null or coalesce(public.tf_role(v_req.restaurant_id), '') not in ('owner', 'manager', 'waiter') then
    raise exception 'Petición no encontrada' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'Otro compañero ya la ha atendido' using errcode = 'P0001';
  end if;
  if p_action not in ('accept', 'reject', 'done')
     or (p_action = 'accept' and v_req.kind <> 'order') or (p_action = 'done' and v_req.kind = 'order') then
    raise exception 'Acción no válida' using errcode = '22023';
  end if;
  if p_staff_id is not null and not exists (select 1 from public.staff_members s
                                             where s.id = p_staff_id and s.restaurant_id = v_req.restaurant_id) then
    raise exception 'Empleado no válido' using errcode = '22023';
  end if;
  perform 1 from public.tables t where t.id = v_req.table_id for update;
  if p_action = 'accept' then
    perform public.tf_apply_guest_order(v_req, p_staff_id);
  end if;
  update public.guest_requests
     set status = case p_action when 'accept' then 'accepted' when 'reject' then 'rejected' else 'done' end,
         resolved_at = now(), resolved_by = auth.uid()
   where id = v_req.id;
end;
$$;

-- QR de carta de cada mesa del local (crea los que falten). Solo gerente.
create function public.table_menu_links(p_restaurant_id uuid)
returns table (table_id uuid, token text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.tf_is_manager(p_restaurant_id) then
    raise exception 'Solo el gerente' using errcode = '42501';
  end if;
  insert into public.table_menu_links (table_id, restaurant_id, token)
  select t.id, t.restaurant_id, encode(extensions.gen_random_bytes(16), 'hex')
    from public.tables t
   where t.restaurant_id = p_restaurant_id and t.archived_at is null and t.shape in ('square', 'rect', 'circle', 'bar')
     and not exists (select 1 from public.table_menu_links l where l.table_id = t.id)
  on conflict do nothing;
  return query select l.table_id, l.token from public.table_menu_links l
    join public.tables t on t.id = l.table_id
   where l.restaurant_id = p_restaurant_id and t.archived_at is null;
end;
$$;

-- QR nuevo para una mesa: el anterior deja de valer y se descarta lo pendiente de esa mesa.
create function public.renew_table_menu_link(p_table_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables;
  v_token text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  select * into v_table from public.tables t where t.id = p_table_id;
  if v_table.id is null or not public.tf_is_manager(v_table.restaurant_id) then
    raise exception 'Mesa no encontrada' using errcode = 'P0002';
  end if;
  if v_table.shape not in ('square', 'rect', 'circle', 'bar') then
    raise exception 'Solo las mesas y barras tienen QR de carta' using errcode = '22023';
  end if;
  insert into public.table_menu_links (table_id, restaurant_id, token) values (p_table_id, v_table.restaurant_id, v_token)
  on conflict (table_id) do update set token = excluded.token, created_at = now();
  update public.guest_requests set status = 'rejected', resolved_at = now(), resolved_by = auth.uid()
   where table_id = p_table_id and status = 'pending';
  return v_token;
end;
$$;

-- Cobro atómico: filas de pago (una por método, mismo checkout_id) + lo cobrado en la comanda.
-- Sin p_parts ni p_amount_cents se cobra todo lo pendiente. Con p_parts ([{lineId, qty}]) se cobran
-- esas unidades; con p_amount_cents, un importe (partes iguales). Cuando no queda nada: cierre de la
-- comanda + deshacer la unión de mesas + mesa «por limpiar». Mismo cálculo que planCheckout (dominio).
-- Idempotente con p_client_op_id (cola offline). Devuelve el cobro agrupado (fila de tf_checkouts).
create function public.checkout_table(
  p_table_id uuid,
  p_method text,
  p_tip_cents integer,
  p_card_cents integer,
  p_cash_cents integer,
  p_staff_id uuid default null,
  p_client_op_id text default null,
  p_parts jsonb default null,
  p_amount_cents integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.tables;
  v_order public.orders;
  v_shift public.cash_shifts;
  v_gross integer;
  v_due integer;
  v_remaining integer;
  v_amount integer;
  v_part_gross integer;
  v_closes boolean;
  v_all_left boolean;
  v_has_kds boolean;
  v_checkout uuid := gen_random_uuid();
  v_staff uuid;
  v_tip_on_card boolean;
begin
  select * into v_table from public.tables t where t.id = p_table_id;
  if v_table.id is null or not public.tf_is_member(v_table.restaurant_id) then
    raise exception 'Mesa no encontrada' using errcode = 'P0002';
  end if;

  if p_client_op_id is not null then
    select coalesce(p.checkout_id, p.id) into v_checkout from public.payments p
     where p.restaurant_id = v_table.restaurant_id and p.client_op_id = p_client_op_id limit 1;
    if found then
      return (select to_jsonb(c) from public.tf_checkouts c where c.id = v_checkout);
    end if;
    v_checkout := gen_random_uuid();
  end if;

  select * into v_order from public.orders o
   where o.table_id = p_table_id and o.status = 'open' for update;
  if v_order.id is null or not exists (select 1 from public.order_items i where i.order_id = v_order.id) then
    raise exception 'La mesa no tiene nada que cobrar' using errcode = 'P0001';
  end if;

  select r.has_kitchen_display into v_has_kds from public.restaurants r where r.id = v_table.restaurant_id;
  if v_has_kds and exists (select 1 from public.order_items i where i.order_id = v_order.id and i.sent_at is null) then
    raise exception 'Hay productos sin enviar: envíalos o elimínalos antes de cobrar' using errcode = 'P0001';
  end if;

  select coalesce(sum(i.unit_price_cents * i.qty), 0) into v_gross from public.order_items i
   where i.order_id = v_order.id and i.void_reason is null and i.comp_reason is null;
  v_due := v_gross - round(v_gross * v_order.discount_pct / 100.0)::integer;
  v_remaining := greatest(0, v_due - v_order.paid_cents);

  if p_parts is null and p_amount_cents is null then
    v_amount := v_remaining;
    v_closes := true;
  else
    if v_remaining <= 0 then
      raise exception 'No queda nada por cobrar' using errcode = 'P0001';
    end if;
    if p_parts is not null then
      if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) = 0 then
        raise exception 'Elige qué se cobra' using errcode = '22023';
      end if;
      -- Unidades pedidas por línea (y) frente a las pendientes de cobrar (q).
      if exists (
        with y as (select (e ->> 'lineId')::uuid as line_id, sum((e ->> 'qty')::integer) as qty
                     from jsonb_array_elements(p_parts) e group by 1)
        select 1 from y left join public.order_items q
          on q.id = y.line_id and q.order_id = v_order.id and q.void_reason is null and q.comp_reason is null
         where q.id is null or y.qty <= 0 or y.qty > q.qty - q.paid_qty) then
        raise exception 'Hay productos que no se pueden cobrar (ya cobrados o invitados)' using errcode = '22023';
      end if;
      with y as (select (e ->> 'lineId')::uuid as line_id, sum((e ->> 'qty')::integer) as qty
                   from jsonb_array_elements(p_parts) e group by 1)
      select not exists (select 1 from public.order_items q left join y on y.line_id = q.id
                          where q.order_id = v_order.id and q.void_reason is null and q.comp_reason is null
                            and q.qty > q.paid_qty and coalesce(y.qty, 0) <> q.qty - q.paid_qty),
             (select coalesce(sum(q.unit_price_cents * y.qty), 0) from y join public.order_items q on q.id = y.line_id)
        into v_all_left, v_part_gross;
      v_amount := case when v_all_left then v_remaining
                       else least(v_remaining, v_part_gross - round(v_part_gross * v_order.discount_pct / 100.0)::integer) end;
      v_closes := v_amount >= v_remaining;
    else
      v_amount := p_amount_cents;
      if v_amount <= 0 then
        raise exception 'Importe no válido' using errcode = '22023';
      end if;
      if v_amount > v_remaining then
        raise exception 'Es más de lo que queda por cobrar' using errcode = '22023';
      end if;
      v_closes := v_amount = v_remaining;
    end if;
  end if;

  if p_method not in ('card', 'cash', 'mixed')
     or p_tip_cents < 0 or p_card_cents < 0 or p_cash_cents < 0
     or p_card_cents + p_cash_cents <> v_amount + p_tip_cents
     or (p_method = 'card' and p_cash_cents <> 0)
     or (p_method = 'cash' and p_card_cents <> 0)
     or (p_method = 'mixed' and (p_card_cents = 0 or p_cash_cents = 0)) then
    raise exception 'El cobro no cuadra con el total de la mesa' using errcode = '22023';
  end if;

  v_shift := public.current_shift(v_table.restaurant_id);
  v_staff := coalesce(p_staff_id, v_order.opened_by_staff_id);
  -- La propina va en la fila de tarjeta si la hay (y cabe), si no en la de efectivo.
  v_tip_on_card := p_card_cents >= p_tip_cents and p_card_cents > 0;

  if p_card_cents > 0 then
    insert into public.payments (restaurant_id, cash_shift_id, order_id, client_op_id, method, amount_cents, tip_cents,
                                 checkout_id, table_label, staff_id)
    values (v_table.restaurant_id, v_shift.id, v_order.id, p_client_op_id, 'card', p_card_cents,
            case when v_tip_on_card then p_tip_cents else 0 end, v_checkout, v_table.label, v_staff);
  end if;
  -- Todo invitado (0 €): queda una fila de efectivo a 0 para que el cobro conste.
  if p_cash_cents > 0 or p_card_cents = 0 then
    insert into public.payments (restaurant_id, cash_shift_id, order_id, client_op_id, method, amount_cents, tip_cents,
                                 checkout_id, table_label, staff_id)
    values (v_table.restaurant_id, v_shift.id, v_order.id, p_client_op_id, 'cash', p_cash_cents,
            case when v_tip_on_card then 0 else p_tip_cents end, v_checkout, v_table.label, v_staff);
  end if;

  perform set_config('tf.trusted', 'on', true);
  if v_closes then
    update public.order_items i set paid_qty = i.qty
     where i.order_id = v_order.id and i.void_reason is null and i.comp_reason is null;
  elsif p_parts is not null then
    update public.order_items i set paid_qty = i.paid_qty + y.qty
      from (select (e ->> 'lineId')::uuid as line_id, sum((e ->> 'qty')::integer) as qty
              from jsonb_array_elements(p_parts) e group by 1) y
     where y.line_id = i.id and i.order_id = v_order.id;
  end if;
  update public.orders set paid_cents = paid_cents + v_amount, updated_at = now() where id = v_order.id;
  if v_closes then
    update public.orders set status = 'closed', closed_at = now(), updated_at = now() where id = v_order.id;
    delete from public.table_groups g
     where g.restaurant_id = v_table.restaurant_id
       and (p_table_id = any (g.member_table_ids) or g.primary_table_id = p_table_id or g.order_id = v_order.id);
    update public.tables set status = 'cleaning' where id = p_table_id;
  end if;
  perform set_config('tf.trusted', 'off', true);

  return (select to_jsonb(c) from public.tf_checkouts c where c.id = v_checkout);
end;
$$;

-- Cierre de caja: guarda el reparto de propinas (calculado en cliente con la misma lógica de
-- dominio), comprueba que cuadra al céntimo y abre la caja siguiente.
create function public.close_shift(p_restaurant_id uuid, p_mode text, p_allocations jsonb)
returns public.cash_shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.cash_shifts;
  v_tips integer;
  v_alloc_sum integer;
begin
  if not public.tf_is_manager(p_restaurant_id) then
    raise exception 'Solo el gerente puede cerrar el turno' using errcode = '42501';
  end if;
  if p_mode not in ('hours', 'weight', 'equal') then
    raise exception 'Modo de reparto no válido' using errcode = '22023';
  end if;
  select * into v_shift from public.cash_shifts c
   where c.restaurant_id = p_restaurant_id and c.closed_at is null for update;
  if v_shift.id is null then
    raise exception 'No hay turno abierto' using errcode = 'P0002';
  end if;

  select coalesce(sum(p.tip_cents), 0) into v_tips from public.payments p where p.cash_shift_id = v_shift.id;
  select coalesce(sum((a ->> 'shareCents')::integer), 0) into v_alloc_sum
    from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) a;
  if v_alloc_sum <> v_tips then
    raise exception 'El reparto (% cts) no coincide con las propinas del turno (% cts)', v_alloc_sum, v_tips
      using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) a
              where not exists (select 1 from public.staff_members s
                                 where s.id = (a ->> 'staffId')::uuid and s.restaurant_id = p_restaurant_id)) then
    raise exception 'El reparto incluye empleados de otro local' using errcode = '22023';
  end if;

  insert into public.tip_allocations (restaurant_id, cash_shift_id, staff_id, share_cents)
  select p_restaurant_id, v_shift.id, (a ->> 'staffId')::uuid, (a ->> 'shareCents')::integer
    from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) a
   where (a ->> 'shareCents')::integer > 0;

  update public.cash_shifts
     set closed_at = now(), status = 'closed', tip_split_mode = p_mode, closed_by = auth.uid()
   where id = v_shift.id
  returning * into v_shift;
  insert into public.cash_shifts (restaurant_id, opened_at) values (p_restaurant_id, v_shift.closed_at);
  return v_shift;
end;
$$;

-- Quita elementos del plano. No se puede con comanda abierta con productos. Las mesas con
-- historial de comandas se archivan (archived_at) para no perder los cobros; el resto se borra.
create function public.delete_floor_elements(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant_id uuid;
begin
  select min(t.restaurant_id::text)::uuid into v_restaurant_id from public.tables t where t.id = any (p_ids);
  if v_restaurant_id is null then
    return;
  end if;
  if not public.tf_is_manager(v_restaurant_id)
     or exists (select 1 from public.tables t where t.id = any (p_ids) and t.restaurant_id <> v_restaurant_id) then
    raise exception 'Solo el gerente puede editar el plano' using errcode = '42501';
  end if;
  if exists (select 1 from public.orders o join public.order_items i on i.order_id = o.id
              where o.table_id = any (p_ids) and o.status = 'open') then
    raise exception 'No se puede borrar una mesa con comanda abierta' using errcode = 'P0001';
  end if;
  delete from public.table_groups g
   where g.restaurant_id = v_restaurant_id
     and (g.primary_table_id = any (p_ids) or g.member_table_ids && p_ids);
  -- Comandas abiertas vacías: se descartan.
  delete from public.orders o where o.table_id = any (p_ids) and o.status = 'open'
     and not exists (select 1 from public.order_items i where i.order_id = o.id);
  update public.tables t set archived_at = now()
   where t.id = any (p_ids) and t.archived_at is null
     and exists (select 1 from public.orders o where o.table_id = t.id);
  delete from public.tables t
   where t.id = any (p_ids) and not exists (select 1 from public.orders o where o.table_id = t.id);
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
    values (p_restaurant_id, p_role, coalesce(nullif(btrim(p_label), ''), 'Enlace temporal'), 'temporary',
            encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + make_interval(mins => p_ttl_minutes), auth.uid())
    returning device_links.id, v_token, device_links.expires_at;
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
  select l.restaurant_id into v_restaurant_id from public.device_links l where l.id = p_link_id;
  if v_restaurant_id is null or not public.tf_is_manager(v_restaurant_id) then
    raise exception 'Enlace no encontrado' using errcode = 'P0002';
  end if;
  update public.device_links set revoked_at = coalesce(revoked_at, now()) where id = p_link_id;
  update public.manager_bind_requests q set status = 'rejected' where q.device_link_id = p_link_id and q.status = 'pending';
  if p_revoke_devices then
    return public.tf_revoke_devices_of_links(array[p_link_id]);
  end if;
  return '{}';
end;
$$;

-- Crea (o reactiva) el dispositivo de una sesión. Interna.
create function public.tf_bind_device(p_restaurant_id uuid, p_auth_user_id uuid, p_link_id uuid, p_label text, p_role text)
returns public.bound_devices
language sql
security definer
set search_path = ''
as $$
  insert into public.bound_devices (restaurant_id, auth_user_id, device_link_id, device_label, device_fingerprint, role, last_seen_at)
  values (p_restaurant_id, p_auth_user_id, p_link_id, p_label, 'tf:' || p_auth_user_id, p_role, now())
  on conflict (auth_user_id) do update
    set restaurant_id = excluded.restaurant_id,
        device_link_id = excluded.device_link_id,
        device_label = excluded.device_label,
        role = excluded.role,
        revoked_at = null,
        manager_unlocked_until = null,
        last_seen_at = now()
  returning *;
$$;

-- Dispositivo tal como lo ve el cliente (sin identificadores de sesión). Interna.
create function public.tf_device_json(d public.bound_devices)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', d.id, 'restaurant_id', d.restaurant_id, 'device_link_id', d.device_link_id, 'role', d.role,
    'device_label', d.device_label, 'last_seen_at', d.last_seen_at, 'revoked_at', d.revoked_at,
    'created_at', d.created_at, 'battery_level', d.battery_level, 'battery_charging', d.battery_charging,
    'manager_unlocked_until', d.manager_unlocked_until);
$$;

-- Vista de una solicitud de gerente (sin hash ni sesión). Interna.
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

-- El dispositivo (sesión anónima de Supabase Auth) canjea el token del QR o enlace.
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
  select * into v_link from public.device_links l
   where l.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
   for update;
  if v_link.id is null or v_link.revoked_at is not null then
    raise exception 'Este QR ya no es válido. Pide al gerente el QR nuevo.' using errcode = '42501';
  end if;
  if v_link.expires_at <= now() then
    raise exception 'Este enlace ha caducado. Pide al gerente uno nuevo.' using errcode = '42501';
  end if;
  if exists (select 1 from public.restaurant_members m where m.user_id = auth.uid()) then
    raise exception 'Esta sesión es de un gerente: usa un dispositivo sin sesión iniciada' using errcode = '42501';
  end if;
  v_label := left(coalesce(nullif(btrim(p_label), ''), v_link.label), 60);
  update public.device_links set used_at = now() where id = v_link.id;

  if v_link.role <> 'manager' then
    v_device := public.tf_bind_device(v_link.restaurant_id, auth.uid(), v_link.id, v_label, v_link.role);
    return jsonb_build_object('status', 'bound', 'device', public.tf_device_json(v_device));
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
  select * into v_req from public.manager_bind_requests q
   where q.id = p_request_id and q.auth_user_id = auth.uid()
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
  return jsonb_build_object('ok', true, 'device', public.tf_device_json(v_device));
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
  select * into v_req from public.manager_bind_requests q where q.id = p_request_id and q.auth_user_id = auth.uid();
  if v_req.id is null then
    raise exception 'Solicitud no encontrada. Vuelve a escanear el QR de gerente.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'request', public.tf_manager_request_json(v_req),
    'restaurant_id', v_req.restaurant_id,
    'device', (select public.tf_device_json(d) from public.bound_devices d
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
  select * into v_req from public.manager_bind_requests q where q.id = p_request_id for update;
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
create function public.device_heartbeat(p_battery_level integer default null, p_charging boolean default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.bound_devices
     set last_seen_at = now(),
         is_online = true,
         battery_level = coalesce(p_battery_level, battery_level),
         battery_charging = coalesce(p_charging, battery_charging)
   where auth_user_id = auth.uid() and revoked_at is null;
$$;


-- Kiosco de fichaje: comprueba el PIN y ficha en un solo paso (una tablet compartida no puede
-- fichar a nadie sin su PIN). Usa el mismo control de intentos que verify_staff_pin.
create function public.clock_staff_by_pin(p_restaurant_id uuid, p_pin text, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff_id uuid;
  v_full_name text;
begin
  select v.id, v.full_name into v_staff_id, v_full_name from public.verify_staff_pin(p_restaurant_id, p_pin, false) v;
  if v_staff_id is null then
    raise exception 'PIN no válido' using errcode = '42501';
  end if;
  return public.clock_staff(v_staff_id, p_action, null) || jsonb_build_object('full_name', v_full_name);
end;
$$;

-- Corrección de una jornada por el gerente (o alta de una que no se fichó), con motivo obligatorio.
-- Queda registrada en time_entry_corrections con los valores anteriores (requisito de la gestoría).
create function public.correct_work_session(
  p_restaurant_id uuid, p_entry_id uuid, p_staff_id uuid,
  p_clock_in timestamptz, p_clock_out timestamptz, p_break_minutes integer, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.time_entries;
  v_end timestamptz := coalesce(p_clock_out, now());
begin
  if not public.tf_is_manager(p_restaurant_id) then
    raise exception 'Solo el gerente puede corregir fichajes' using errcode = '42501';
  end if;
  if not exists (select 1 from public.staff_members s where s.id = p_staff_id and s.restaurant_id = p_restaurant_id) then
    raise exception 'Empleado no encontrado' using errcode = 'P0002';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Escribe el motivo de la corrección' using errcode = '22023';
  end if;
  if p_clock_in is null or p_clock_in > now() + interval '2 minutes' or v_end <= p_clock_in
     or v_end > now() + interval '2 minutes' or v_end - p_clock_in > interval '16 hours' then
    raise exception 'Horario no válido (la salida va después de la entrada y como mucho 16 h)' using errcode = '22023';
  end if;
  if coalesce(p_break_minutes, 0) < 0 or coalesce(p_break_minutes, 0) * interval '1 minute' >= v_end - p_clock_in then
    raise exception 'Las pausas no pueden durar más que la jornada' using errcode = '22023';
  end if;
  if p_entry_id is not null then
    select * into v_entry from public.time_entries e
     where e.id = p_entry_id and e.restaurant_id = p_restaurant_id and e.staff_id = p_staff_id
     for update;
    if v_entry.id is null then
      raise exception 'Jornada no encontrada' using errcode = 'P0002';
    end if;
    if p_clock_out is null and v_entry.clock_out is not null then
      raise exception 'Indica la hora de salida' using errcode = '22023';
    end if;
  elsif p_clock_out is null then
    raise exception 'Indica la hora de salida' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.time_entries e
     where e.staff_id = p_staff_id and e.id is distinct from p_entry_id
       and tstzrange(e.clock_in, coalesce(e.clock_out, now())) && tstzrange(p_clock_in, v_end)
  ) then
    raise exception 'Se solapa con otra jornada de esa persona' using errcode = '23P01';
  end if;

  if p_entry_id is null then
    insert into public.time_entries (restaurant_id, staff_id, clock_in, clock_out, break_minutes, source)
    values (p_restaurant_id, p_staff_id, p_clock_in, p_clock_out, coalesce(p_break_minutes, 0), 'pin')
    returning * into v_entry;
    insert into public.time_entry_corrections (restaurant_id, time_entry_id, corrected_by_user_id,
      prev_clock_in, prev_clock_out, prev_break_minutes, new_clock_in, new_clock_out, new_break_minutes, reason)
    values (p_restaurant_id, v_entry.id, auth.uid(), p_clock_in, null, 0, p_clock_in, p_clock_out,
      coalesce(p_break_minutes, 0), trim(p_reason));
    return v_entry.id;
  end if;

  insert into public.time_entry_corrections (restaurant_id, time_entry_id, corrected_by_user_id,
    prev_clock_in, prev_clock_out, prev_break_minutes, new_clock_in, new_clock_out, new_break_minutes, reason)
  values (p_restaurant_id, v_entry.id, auth.uid(), v_entry.clock_in, v_entry.clock_out, v_entry.break_minutes,
    p_clock_in, p_clock_out, case when p_clock_out is null then v_entry.break_minutes else coalesce(p_break_minutes, 0) end,
    trim(p_reason));
  if p_clock_out is null then
    -- Jornada en curso: solo se corrige la entrada (las pausas siguen como se ficharon).
    update public.time_entries set clock_in = p_clock_in where id = v_entry.id;
  else
    -- Jornada cerrada: el total de pausas pasa a ser el indicado.
    delete from public.time_entry_breaks b where b.time_entry_id = v_entry.id;
    update public.time_entries
       set clock_in = p_clock_in, clock_out = p_clock_out, break_minutes = coalesce(p_break_minutes, 0), paused_at = null
     where id = v_entry.id;
  end if;
  return v_entry.id;
end;
$$;

-- Si un turno cambia de persona (lo mueve el gerente), la solicitud de cambio pendiente deja de valer.
create function public.tf_shifts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.staff_id is distinct from old.staff_id then
    new.swap_requested := false;
    new.swap_to_staff_id := null;
    new.swap_note := null;
    new.swap_requested_at := null;
  end if;
  return new;
end;
$$;
create trigger tf_shifts_guard before update on public.shifts
  for each row execute function public.tf_shifts_guard();

-- Pedir (o retirar) un cambio de turno propio. Quien lo pide se identifica con su PIN (kiosco).
create function public.request_shift_swap(
  p_restaurant_id uuid, p_pin text, p_shift_id uuid, p_to_staff_id uuid, p_note text, p_withdraw boolean default false)
returns public.shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff_id uuid;
  v_shift public.shifts;
begin
  select v.id into v_staff_id from public.verify_staff_pin(p_restaurant_id, p_pin, false) v;
  if v_staff_id is null then
    raise exception 'PIN no válido' using errcode = '42501';
  end if;
  select * into v_shift from public.shifts s
   where s.id = p_shift_id and s.restaurant_id = p_restaurant_id for update;
  if v_shift.id is null then
    raise exception 'Turno no encontrado' using errcode = 'P0002';
  end if;
  if v_shift.staff_id <> v_staff_id then
    raise exception 'Ese turno no es tuyo' using errcode = '42501';
  end if;
  if coalesce(p_withdraw, false) then
    update public.shifts set swap_requested = false, swap_to_staff_id = null, swap_note = null, swap_requested_at = null
     where id = v_shift.id returning * into v_shift;
    return v_shift;
  end if;
  if v_shift.starts_at <= now() then
    raise exception 'Ese turno ya ha empezado' using errcode = '22023';
  end if;
  if p_to_staff_id = v_staff_id then
    raise exception 'Elige a otra persona' using errcode = '22023';
  end if;
  if p_to_staff_id is not null and not exists (
    select 1 from public.staff_members s where s.id = p_to_staff_id and s.restaurant_id = p_restaurant_id and s.active) then
    raise exception 'Empleado no encontrado' using errcode = 'P0002';
  end if;
  if char_length(trim(coalesce(p_note, ''))) > 200 then
    raise exception 'La nota es demasiado larga (máx. 200)' using errcode = '22023';
  end if;
  update public.shifts
     set swap_requested = true, swap_to_staff_id = p_to_staff_id, swap_note = nullif(trim(coalesce(p_note, '')), ''),
         swap_requested_at = now(), swap_approved_by = null
   where id = v_shift.id returning * into v_shift;
  return v_shift;
end;
$$;

-- Gerente: aprobar (el turno pasa a otra persona) o rechazar un cambio pedido.
create function public.resolve_shift_swap(p_restaurant_id uuid, p_shift_id uuid, p_approve boolean, p_to_staff_id uuid default null)
returns public.shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.shifts;
begin
  if not public.tf_is_manager(p_restaurant_id) then
    raise exception 'Solo el gerente puede aprobar cambios de turno' using errcode = '42501';
  end if;
  select * into v_shift from public.shifts s
   where s.id = p_shift_id and s.restaurant_id = p_restaurant_id for update;
  if v_shift.id is null then
    raise exception 'Turno no encontrado' using errcode = 'P0002';
  end if;
  if not v_shift.swap_requested then
    raise exception 'Ese turno no tiene ningún cambio pedido' using errcode = '22023';
  end if;
  if not coalesce(p_approve, false) then
    update public.shifts set swap_requested = false, swap_to_staff_id = null, swap_note = null, swap_requested_at = null
     where id = v_shift.id returning * into v_shift;
    return v_shift;
  end if;
  if p_to_staff_id is null or p_to_staff_id = v_shift.staff_id then
    raise exception 'Elige quién se queda el turno' using errcode = '22023';
  end if;
  if not exists (select 1 from public.staff_members s where s.id = p_to_staff_id and s.restaurant_id = p_restaurant_id and s.active) then
    raise exception 'Empleado no encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.shifts s
              where s.restaurant_id = p_restaurant_id and s.staff_id = p_to_staff_id and s.id <> v_shift.id
                and s.starts_at = v_shift.starts_at) then
    raise exception 'Esa persona ya tiene ese turno ese día' using errcode = '23505';
  end if;
  -- tf_shifts_guard limpia la solicitud al cambiar de persona.
  update public.shifts set staff_id = p_to_staff_id where id = v_shift.id returning * into v_shift;
  return v_shift;
end;
$$;

-- Permisos de ejecución: solo las funciones de TurnoFácil (no se tocan las *_rpc existentes).
-- Supabase da EXECUTE a anon por defecto: se quita en todas; las internas tampoco para authenticated.
do $grants$
declare
  f record;
  internal text[] := array['issue_activation_code', 'tf_revoke_devices_of_links', 'tf_bind_device', 'tf_device_json',
                           'tf_manager_request_json', 'tf_tables_guard', 'tf_order_items_guard', 'tf_slugify',
                           'tf_shifts_guard', 'tf_order_items_price', 'tf_orders_guard', 'tf_manager_ok',
                           'tf_apply_guest_order', 'tf_guest_table', 'tf_guest_rate_check'];
  -- Lo único que puede llamar un cliente sin cuenta (anon), siempre con el token del QR de su mesa.
  guest text[] := array['guest_menu', 'guest_submit_order', 'guest_call', 'guest_request_status'];
  client text[] := array['tf_role', 'tf_is_member', 'tf_is_manager', 'tf_my_restaurants',
    'activate_restaurant', 'issue_activation_code', 'verify_staff_pin', 'lock_device_session', 'set_staff_pin', 'clock_staff',
    'current_shift', 'checkout_table', 'close_shift', 'delete_floor_elements', 'create_temporary_link',
    'rotate_printed_link', 'get_printed_link', 'revoke_device_link', 'redeem_device_link',
    'confirm_manager_binding', 'get_manager_bind_request', 'decide_manager_bind_request', 'device_heartbeat',
    'clock_staff_by_pin', 'correct_work_session', 'request_shift_swap', 'resolve_shift_swap',
    'adjust_order_line', 'set_order_discount', 'seat_reservation', 'resolve_guest_request', 'table_menu_links',
    'renew_table_menu_link', 'tf_price_line'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = any (internal || client || guest) loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.proname = 'issue_activation_code' then
      execute format('revoke execute on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    elsif f.proname = any (guest) then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.proname = any (client) then
      execute format('grant execute on function %s to authenticated', f.sig);
    else
      execute format('revoke execute on function %s from authenticated', f.sig);
    end if;
  end loop;
end;
$grants$;

-- Fotos de fondo del plano: bucket público (las URL llevan un uuid) con una carpeta por local.
-- Solo el gerente del local sube o borra en su carpeta. Si el proyecto no tiene Storage, se omite.
do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'TurnoFácil · sin Storage: las fotos de fondo del plano no estarán disponibles';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('floor-plans', 'floor-plans', true, 2000000, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
  execute $p$create policy tf_floor_plans_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'floor-plans' and case when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                     then public.tf_is_manager(((storage.foldername(name))[1])::uuid) else false end)$p$;
  execute $p$create policy tf_floor_plans_delete on storage.objects for delete to authenticated
    using (bucket_id = 'floor-plans' and case when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                     then public.tf_is_manager(((storage.foldername(name))[1])::uuid) else false end)$p$;
end;
$storage$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Realtime (solo las tablas que aún no estén publicadas)
-- ─────────────────────────────────────────────────────────────────────────────

do $realtime$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach t in array array['restaurants', 'tables', 'table_groups', 'orders', 'order_items', 'payments',
                           'cash_shifts', 'staff_members', 'time_entries', 'time_entry_breaks', 'bound_devices',
                           'menu_items', 'manager_bind_requests', 'zones', 'shifts', 'reservations', 'guest_requests'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$realtime$;
