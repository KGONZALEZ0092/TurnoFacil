/**
 * Filas de Supabase (snake_case) ⇄ modelo de dominio (camelCase).
 * Los tipos de fila reflejan `supabase/migrations/*_init.sql`. Cuando el
 * esquema crezca conviene sustituirlos por `supabase gen types typescript`.
 */
import type {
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
}
export const toRestaurant = (r: RestaurantRow): Restaurant => ({
  id: r.id,
  name: r.name,
  alertMinutes: r.alert_minutes,
  hasKitchenDisplay: r.has_kitchen_display,
  tipSplitMode: r.tip_split_mode,
});

export interface ZoneRow {
  id: string;
  name: string;
  sort_order: number;
}
export const toZone = (r: ZoneRow): Zone => ({ id: r.id, name: r.name, sortOrder: r.sort_order });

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
  member_ids: string[];
  created_at: string;
}
export const toTableGroup = (r: TableGroupRow): TableGroup => ({ id: r.id, memberIds: r.member_ids, createdAt: r.created_at });

export interface MenuItemRow {
  id: string;
  name: string;
  category: MenuItem["category"];
  price_cents: number;
  station: MenuItem["station"];
  active: boolean;
  sort_order: number;
}
export const toMenuItem = (r: MenuItemRow): MenuItem => ({
  id: r.id,
  name: r.name,
  category: r.category,
  priceCents: r.price_cents,
  station: r.station,
  active: r.active,
  sortOrder: r.sort_order,
});

export interface TicketLineRow {
  id: string;
  ticket_id: string;
  menu_item_id: string | null;
  name: string;
  price_cents: number;
  qty: number;
  station: TicketLine["station"];
  note: string | null;
  status: TicketLine["status"];
  sent_at: string | null;
  ready_at: string | null;
  created_at: string;
}
export const toTicketLine = (r: TicketLineRow): TicketLine => ({
  id: r.id,
  menuItemId: r.menu_item_id,
  name: r.name,
  priceCents: r.price_cents,
  qty: r.qty,
  station: r.station,
  note: r.note,
  status: r.status,
  sentAt: r.sent_at,
  readyAt: r.ready_at,
});

export interface TicketRow {
  id: string;
  table_id: string;
  waiter_staff_id: string | null;
  opened_at: string;
  last_sent_at: string | null;
  ticket_lines?: TicketLineRow[];
}
export const toTicket = (r: TicketRow): Ticket => ({
  id: r.id,
  tableId: r.table_id,
  waiterStaffId: r.waiter_staff_id,
  openedAt: r.opened_at,
  lastSentAt: r.last_sent_at,
  lines: [...(r.ticket_lines ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(toTicketLine),
});

export interface PaymentRow {
  id: string;
  shift_id: string;
  ticket_id: string | null;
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
  ticketId: r.ticket_id,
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

export interface ShiftRow {
  id: string;
  opened_at: string;
  closed_at: string | null;
  tip_split_mode: Shift["tipSplitMode"];
}
export const toShift = (r: ShiftRow): Shift => ({
  id: r.id,
  openedAt: r.opened_at,
  closedAt: r.closed_at,
  tipSplitMode: r.tip_split_mode,
});

export interface StaffRow {
  id: string;
  full_name: string;
  role: Staff["role"];
  weight: number | string;
  active: boolean;
}
export const STAFF_COLUMNS = "id, full_name, role, weight, active";
export const toStaff = (r: StaffRow): Staff => ({
  id: r.id,
  fullName: r.full_name,
  role: r.role,
  weight: Number(r.weight),
  active: r.active,
});

export interface TimeEntryRow {
  id: string;
  staff_id: string;
  action: TimeEntry["action"];
  at: string;
  correction_reason: string | null;
}
export const toTimeEntry = (r: TimeEntryRow): TimeEntry => ({
  id: r.id,
  staffId: r.staff_id,
  action: r.action,
  at: r.at,
  correctionReason: r.correction_reason,
});

export interface BoundDeviceRow {
  id: string;
  device_link_id: string | null;
  label: string;
  role: BoundDevice["role"];
  last_seen_at: string | null;
  battery_pct: number | null;
  charging: boolean | null;
  revoked_at: string | null;
}
export const toBoundDevice = (r: BoundDeviceRow): BoundDevice => ({
  id: r.id,
  label: r.label,
  role: r.role,
  linkId: r.device_link_id,
  lastSeenAt: r.last_seen_at,
  batteryPct: r.battery_pct,
  charging: r.charging,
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
export const BOUND_DEVICE_COLUMNS = "id, device_link_id, label, role, last_seen_at, battery_pct, charging, revoked_at";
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
  expiresAt: r.expires_at,
  revokedAt: r.revoked_at,
  usedAt: r.used_at,
  createdAt: r.created_at,
});
