import { DEFAULT_GUEST_MODE, isGuestMode, type GuestRequest } from "../../domain/guest";
/**
 * Filas de Supabase (snake_case) ⇄ modelo de dominio (camelCase).
 * Los tipos de fila reflejan el esquema real del proyecto (`supabase/SCHEMA_EXISTENTE.md`)
 * más lo que añade `supabase/migrations/20261220120000_turnofacil_sobre_esquema_existente.sql`.
 * Cuando el esquema crezca conviene sustituirlos por `supabase gen types typescript`.
 */
import { shiftDate, slotOf, type RotaShift } from "../../domain/rota";
import { normalizeAllergens } from "../../domain/menu";
import type { Reservation } from "../../domain/reservations";
import type {
  Course,
  LineModifier,
  ModifierGroup,
  BoundDevice,
  DeviceLink,
  FloorElement,
  ManagerBindRequest,
  MenuItem,
  Payment,
  Restaurant,
  Shift,
  Staff,
  TableGroup,
  Ticket,
  TicketLine,
  TimeEntry,
  Zone,
} from "../../domain/types";

export interface RestaurantRow {
  id: string;
  name: string;
  alert_minutes: number;
  has_kitchen_display: boolean;
  tip_split_mode: Restaurant["tipSplitMode"];
  guest_ordering?: string | null;
}
export const RESTAURANT_COLUMNS = "id, name, alert_minutes, has_kitchen_display, tip_split_mode, guest_ordering";
export const toRestaurant = (r: RestaurantRow): Restaurant => ({
  id: r.id,
  name: r.name,
  alertMinutes: r.alert_minutes,
  hasKitchenDisplay: r.has_kitchen_display,
  tipSplitMode: r.tip_split_mode,
  guestOrdering: isGuestMode(r.guest_ordering) ? r.guest_ordering : DEFAULT_GUEST_MODE,
});

export interface GuestRequestRow {
  id: string;
  table_id: string;
  kind: GuestRequest["kind"];
  items: GuestRequest["items"] | null;
  note: string | null;
  status: GuestRequest["status"];
  created_at: string;
  resolved_at: string | null;
}
export const GUEST_REQUEST_COLUMNS = "id, table_id, kind, items, note, status, created_at, resolved_at";
export const toGuestRequest = (r: GuestRequestRow): GuestRequest => ({
  id: r.id,
  tableId: r.table_id,
  kind: r.kind,
  items: r.items ?? [],
  note: r.note,
  status: r.status,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at,
});

export interface ZoneRow {
  id: string;
  name: string;
  sort_order: number;
  background_url?: string | null;
  background_opacity?: number | null;
}
export const ZONE_COLUMNS = "id, name, sort_order, background_url, background_opacity";
export const toZone = (r: ZoneRow): Zone => ({
  id: r.id,
  name: r.name,
  sortOrder: r.sort_order,
  backgroundUrl: r.background_url ?? null,
  backgroundOpacity: r.background_opacity ?? 60,
});

/** Tabla `tables` (mesas, barras, paredes y columnas del plano). */
export interface FloorElementRow {
  id: string;
  restaurant_id: string;
  zone_id: string;
  label: string;
  shape: FloorElement["shape"];
  style: FloorElement["style"];
  seats: number;
  x_pct: number | string;
  y_pct: number | string;
  w_pct: number | string;
  h_pct: number | string;
  rotation_deg: number | string;
  status: FloorElement["status"];
}
export const toFloorElement = (r: FloorElementRow): FloorElement => ({
  id: r.id,
  zoneId: r.zone_id,
  label: r.label,
  shape: r.shape,
  style: r.style,
  seats: r.seats,
  xPct: Number(r.x_pct),
  yPct: Number(r.y_pct),
  wPct: Number(r.w_pct),
  hPct: Number(r.h_pct),
  rotationDeg: Number(r.rotation_deg),
  status: r.status,
});
/** Columnas que edita el gerente (el estado de servicio no se toca desde el editor). */
export const fromFloorElementLayout = (e: FloorElement, restaurantId: string) => ({
  id: e.id,
  restaurant_id: restaurantId,
  zone_id: e.zoneId,
  label: e.label,
  shape: e.shape,
  style: e.style,
  seats: e.seats,
  x_pct: round2(e.xPct),
  y_pct: round2(e.yPct),
  w_pct: round2(e.wPct),
  h_pct: round2(e.hPct),
  rotation_deg: round2(e.rotationDeg) % 360,
});
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface TableGroupRow {
  id: string;
  member_table_ids: string[];
  created_at: string;
}
export const TABLE_GROUP_COLUMNS = "id, member_table_ids, created_at";
export const toTableGroup = (r: TableGroupRow): TableGroup => ({ id: r.id, memberIds: r.member_table_ids, createdAt: r.created_at });

export interface MenuItemRow {
  id: string;
  name: string;
  category: MenuItem["category"];
  price_cents: number;
  station: MenuItem["station"];
  active: boolean;
  sort_order: number;
  allergens?: string[] | null;
  modifier_groups?: ModifierGroup[] | null;
  course?: number | null;
}
export const MENU_ITEM_COLUMNS = "id, name, category, price_cents, station, active, sort_order, allergens, modifier_groups, course";
const toCourse = (v: number | null | undefined): Course | null => (v === 1 || v === 2 || v === 3 ? v : null);
export const toMenuItem = (r: MenuItemRow): MenuItem => ({
  id: r.id,
  name: r.name,
  category: r.category,
  priceCents: r.price_cents,
  station: r.station,
  active: r.active,
  sortOrder: r.sort_order,
  allergens: normalizeAllergens(r.allergens ?? []),
  modifierGroups: Array.isArray(r.modifier_groups) ? r.modifier_groups : [],
  course: toCourse(r.course),
});

/**
 * Tabla `order_items`. Estado: `sent_at` nulo = borrador (aún en la mesa);
 * `status` 'pending' = enviada a barra/cocina, 'ready' = lista.
 */
export interface TicketLineRow {
  id: string;
  order_id: string;
  menu_item_id: string | null;
  title: string;
  unit_price_cents: number;
  qty: number;
  station: TicketLine["station"];
  notes: string | null;
  status: string;
  sent_at: string | null;
  ready_at: string | null;
  created_at: string;
  allergens?: string[] | null;
  modifiers?: LineModifier[] | null;
  course?: number | null;
  fired_at?: string | null;
  served_at?: string | null;
  comp_reason?: string | null;
  void_reason?: string | null;
  paid_qty?: number | null;
}
export const LINE_COLUMNS =
  "id, order_id, menu_item_id, title, unit_price_cents, qty, station, notes, status, sent_at, ready_at, created_at, allergens, modifiers, course, fired_at, served_at, comp_reason, void_reason, paid_qty";
export const lineStatusOf = (r: Pick<TicketLineRow, "status" | "sent_at">): TicketLine["status"] =>
  r.sent_at === null ? "draft" : r.status === "ready" ? "ready" : "sent";
export const toTicketLine = (r: TicketLineRow): TicketLine => ({
  id: r.id,
  menuItemId: r.menu_item_id,
  name: r.title,
  priceCents: r.unit_price_cents,
  qty: r.qty,
  station: r.station,
  note: r.notes?.trim() ? r.notes : null,
  status: lineStatusOf(r),
  sentAt: r.sent_at,
  readyAt: r.ready_at,
  allergens: normalizeAllergens(r.allergens ?? []),
  modifiers: Array.isArray(r.modifiers) ? r.modifiers : [],
  course: toCourse(r.course),
  firedAt: r.fired_at ?? null,
  servedAt: r.served_at ?? null,
  compReason: r.comp_reason ?? null,
  voidReason: r.void_reason ?? null,
  paidQty: r.paid_qty ?? 0,
});

/** Tabla `orders` (comanda de una mesa) con sus `order_items`. */
export interface TicketRow {
  id: string;
  table_id: string;
  opened_by_staff_id: string | null;
  opened_at: string;
  guests?: number | null;
  discount_pct?: number | null;
  discount_reason?: string | null;
  paid_cents?: number | null;
  order_items?: TicketLineRow[];
}
export const TICKET_SELECT = `id, table_id, opened_by_staff_id, opened_at, guests, discount_pct, discount_reason, paid_cents, order_items (${LINE_COLUMNS})`;
export const toTicket = (r: TicketRow): Ticket => {
  const lines = [...(r.order_items ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const sent = lines.map((l) => l.sent_at).filter((v): v is string => v !== null).sort();
  return {
    id: r.id,
    tableId: r.table_id,
    waiterStaffId: r.opened_by_staff_id,
    openedAt: r.opened_at,
    lastSentAt: sent.length > 0 ? sent[sent.length - 1] : null,
    lines: lines.map(toTicketLine),
    guests: r.guests ?? null,
    discountPct: r.discount_pct ?? 0,
    discountReason: r.discount_reason ?? null,
    paidCents: r.paid_cents ?? 0,
  };
};

/** Vista `tf_checkouts`: un cobro (varias filas de `payments` si es mixto) agrupado. */
export interface PaymentRow {
  id: string;
  shift_id: string;
  order_id: string | null;
  table_label: string;
  method: Payment["method"];
  subtotal_cents: number;
  tip_cents: number;
  card_cents: number;
  cash_cents: number;
  total_cents: number;
  staff_id: string | null;
  paid_at: string;
}
export const toPayment = (r: PaymentRow): Payment => ({
  id: r.id,
  shiftId: r.shift_id,
  ticketId: r.order_id,
  tableLabel: r.table_label,
  method: r.method,
  subtotalCents: r.subtotal_cents,
  tipCents: r.tip_cents,
  cardCents: r.card_cents,
  cashCents: r.cash_cents,
  totalCents: r.total_cents,
  staffId: r.staff_id,
  paidAt: r.paid_at,
});

/** Tabla `cash_shifts` (caja del turno). */
export interface ShiftRow {
  id: string;
  opened_at: string;
  closed_at: string | null;
  tip_split_mode: Shift["tipSplitMode"] | null;
}
export const toShift = (r: ShiftRow): Shift => ({
  id: r.id,
  openedAt: r.opened_at,
  closedAt: r.closed_at,
  tipSplitMode: r.tip_split_mode,
});

/** Tabla `shifts` (cuadrante): el día y el turno se deducen de la hora de inicio. */
export interface RotaShiftRow {
  id: string;
  staff_id: string;
  starts_at: string;
  ends_at: string;
  zone_id: string | null;
  swap_requested: boolean;
  swap_to_staff_id: string | null;
  swap_note: string | null;
  swap_requested_at: string | null;
}
export const ROTA_COLUMNS = "id, staff_id, starts_at, ends_at, zone_id, swap_requested, swap_to_staff_id, swap_note, swap_requested_at";
export const toRotaShift = (r: RotaShiftRow): RotaShift => ({
  id: r.id,
  staffId: r.staff_id,
  date: shiftDate(r.starts_at),
  slot: slotOf(r.starts_at),
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  zoneId: r.zone_id,
  swap: r.swap_requested
    ? { toStaffId: r.swap_to_staff_id, note: r.swap_note ?? "", requestedAt: r.swap_requested_at ?? r.starts_at }
    : null,
});

/** Tabla `staff_members` (sin `pin_hash`, que nunca sale del servidor). */
export interface StaffRow {
  id: string;
  full_name: string;
  role: Staff["role"];
  hourly_tip_weight: number | string;
  active: boolean;
}
export const STAFF_COLUMNS = "id, full_name, role, hourly_tip_weight, active";
export const toStaff = (r: StaffRow): Staff => ({
  id: r.id,
  fullName: r.full_name,
  role: r.role,
  weight: Number(r.hourly_tip_weight),
  active: r.active,
});

/** Evento de fichaje tal como lo devuelve la RPC `clock_staff`. */
export interface TimeEntryRow {
  id: string;
  staff_id: string;
  action: TimeEntry["action"];
  at: string;
}
export const toTimeEntry = (r: TimeEntryRow): TimeEntry => ({
  id: r.id,
  staffId: r.staff_id,
  action: r.action,
  at: r.at,
  correctionReason: null,
});

/**
 * Tabla `time_entries`: una sesión de trabajo (entrada, salida y minutos de pausa) con
 * la hora exacta de cada pausa (`time_entry_breaks`) y sus correcciones con motivo.
 */
export interface TimeSessionRow {
  id: string;
  staff_id: string;
  clock_in: string;
  clock_out: string | null;
  break_minutes: number;
  paused_at: string | null;
  time_entry_breaks?: { id: string; started_at: string; ended_at: string | null }[];
  time_entry_corrections?: { reason: string; created_at: string }[];
}
export const TIME_SESSION_SELECT =
  "id, staff_id, clock_in, clock_out, break_minutes, paused_at, time_entry_breaks (id, started_at, ended_at), time_entry_corrections (reason, created_at)";

/**
 * Sesiones → eventos del dominio (entrada, pausa, reanudar, salida), ordenados por hora.
 * Las sesiones antiguas con minutos de pausa pero sin pausas detalladas se representan con
 * una pausa justo antes de la salida, para que las horas trabajadas cuadren.
 */
export function sessionsToTimeEntries(rows: TimeSessionRow[]): TimeEntry[] {
  const events: TimeEntry[] = [];
  for (const s of rows) {
    const corrections = [...(s.time_entry_corrections ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
    const reason = corrections.length > 0 ? corrections[corrections.length - 1].reason : null;
    const ev = (id: string, action: TimeEntry["action"], at: string, correctionReason: string | null = null) =>
      events.push({ id, staffId: s.staff_id, action, at, correctionReason });

    ev(`${s.id}:in`, "in", s.clock_in, reason);
    const breaks = [...(s.time_entry_breaks ?? [])].sort((a, b) => a.started_at.localeCompare(b.started_at));
    for (const b of breaks) {
      ev(`${b.id}:pause`, "pause", b.started_at);
      // Si la salida cerró la pausa a la vez, no hay «reanudar» (se pasa de pausa a salida).
      if (b.ended_at && b.ended_at !== s.clock_out) ev(`${b.id}:resume`, "resume", b.ended_at);
    }
    if (breaks.length === 0 && s.break_minutes > 0 && s.clock_out) {
      const end = Date.parse(s.clock_out);
      ev(`${s.id}:pause`, "pause", new Date(end - s.break_minutes * 60_000).toISOString(), reason);
      ev(`${s.id}:resume`, "resume", new Date(end - 1).toISOString());
    } else if (breaks.length === 0 && s.paused_at) {
      ev(`${s.id}:pause`, "pause", s.paused_at);
    }
    if (s.clock_out) ev(`${s.id}:out`, "out", s.clock_out, reason);
  }
  return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export interface BoundDeviceRow {
  id: string;
  device_link_id: string | null;
  device_label: string;
  role: BoundDevice["role"];
  last_seen_at: string | null;
  battery_level: number | null;
  battery_charging: boolean | null;
  revoked_at: string | null;
}
export const toBoundDevice = (r: BoundDeviceRow): BoundDevice => ({
  id: r.id,
  label: r.device_label,
  role: r.role,
  linkId: r.device_link_id,
  lastSeenAt: r.last_seen_at,
  batteryPct: r.battery_level,
  charging: r.battery_charging,
  revokedAt: r.revoked_at,
});

export interface DeviceLinkRow {
  id: string;
  label: string;
  role: DeviceLink["role"];
  kind: DeviceLink["kind"];
  expires_at: string | null;
  revoked_at: string | null;
  used_at: string | null;
  created_at: string;
}
export const DEVICE_LINK_COLUMNS = "id, label, role, kind, expires_at, revoked_at, used_at, created_at";
export const BOUND_DEVICE_COLUMNS = "id, device_link_id, device_label, role, last_seen_at, battery_level, battery_charging, revoked_at";
/** Solicitud de gerente tal como la devuelven las RPC (`tf_manager_request_json`) o la tabla. */
export interface ManagerBindRequestRow {
  id: string;
  label: string;
  status: ManagerBindRequest["status"];
  sent_to: string;
  created_at: string;
  expires_at: string;
  bound_device_id?: string | null;
}
export const MANAGER_REQUEST_COLUMNS = "id, label, status, sent_to, created_at, expires_at";
export const toManagerBindRequest = (r: ManagerBindRequestRow): ManagerBindRequest => ({
  id: r.id,
  label: r.label,
  status: r.status === "pending" && Date.parse(r.expires_at) <= Date.now() ? "expired" : r.status,
  sentTo: r.sent_to,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  deviceId: r.bound_device_id ?? null,
});

export const toDeviceLink = (r: DeviceLinkRow): DeviceLink => ({
  id: r.id,
  label: r.label,
  role: r.role,
  kind: r.kind,
  // Los QR impresos no caducan: en BD llevan expires_at = 'infinity'.
  expiresAt: r.expires_at === null || r.expires_at === "infinity" ? null : r.expires_at,
  revokedAt: r.revoked_at,
  usedAt: r.used_at,
  createdAt: r.created_at,
});

/** Tabla `reservations` (la añade la migración de TurnoFácil). */
export interface ReservationRow {
  id: string;
  kind: Reservation["kind"];
  name: string;
  phone: string | null;
  party_size: number;
  starts_at: string;
  duration_min: number;
  table_ids: string[];
  note: string | null;
  status: Reservation["status"];
  created_at: string;
  seated_at: string | null;
}
export const RESERVATION_COLUMNS = "id, kind, name, phone, party_size, starts_at, duration_min, table_ids, note, status, created_at, seated_at";
export const toReservation = (r: ReservationRow): Reservation => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  phone: r.phone,
  partySize: r.party_size,
  at: r.starts_at,
  durationMin: r.duration_min,
  tableIds: r.table_ids ?? [],
  note: r.note,
  status: r.status,
  createdAt: r.created_at,
  seatedAt: r.seated_at,
});
