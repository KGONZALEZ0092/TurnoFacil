/**
 * Modelo de dominio de TurnoFácil.
 *
 * Independiente de la UI y del backend: lo usan tanto `DemoMemoryRepository`
 * como `SupabaseRepository`. Los importes van siempre en céntimos (enteros)
 * y las fechas en ISO 8601 (UTC).
 */

export type Id = string;
export type IsoDateTime = string;
export type Cents = number;

// ─── Local y roles ────────────────────────────────────────────────────────────

export type StaffRole = "owner" | "manager" | "waiter" | "kitchen";
/**
 * Roles con los que se puede vincular un dispositivo por QR/enlace.
 * `manager` solo con el QR de gerente y con segunda barrera (código al email del dueño
 * o aprobación de otro gerente); después, cada entrada exige un PIN de gerente.
 */
export type DeviceRole = Extract<StaffRole, "waiter" | "kitchen" | "manager">;
/** Roles que admiten enlaces temporales (el de gerente solo existe como QR impreso). */
export type TemporaryLinkRole = Extract<DeviceRole, "waiter" | "kitchen">;

export type TipSplitMode = "hours" | "weight" | "equal";

export interface Restaurant {
  id: Id;
  name: string;
  /** Minutos a partir de los cuales una comanda pasa a DEMORA en el KDS. */
  alertMinutes: number;
  /** `false` = local sin pantalla en cocina: se sirve/cobra sin esperar al KDS. */
  hasKitchenDisplay: boolean;
  tipSplitMode: TipSplitMode;
}

export type RestaurantSettings = Pick<Restaurant, "name" | "alertMinutes" | "hasKitchenDisplay" | "tipSplitMode">;

// ─── Plano ────────────────────────────────────────────────────────────────────

export interface Zone {
  id: Id;
  name: string;
  sortOrder: number;
}

export type ElementShape = "square" | "rect" | "circle" | "bar" | "wall" | "column";
export type ElementStyle = "standard" | "wood" | "contrast";
export type TableStatus = "free" | "occupied" | "bill_requested" | "cleaning";

/** Mesa, barra, pared o columna del plano. Coordenadas en % (0–100) del lienzo de la zona. */
export interface FloorElement {
  id: Id;
  zoneId: Id;
  label: string;
  shape: ElementShape;
  style: ElementStyle;
  seats: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  rotationDeg: number;
  status: TableStatus;
}

export interface TableGroup {
  id: Id;
  memberIds: Id[];
  createdAt: IsoDateTime;
}

// ─── Carta y comandas ─────────────────────────────────────────────────────────

export type MenuCategory = "drinks" | "tapas" | "food";
export type Station = "bar" | "kitchen";

export interface MenuItem {
  id: Id;
  name: string;
  category: MenuCategory;
  priceCents: Cents;
  station: Station;
  active: boolean;
  sortOrder: number;
}

/** draft = aún en el móvil del camarero · sent = en barra/cocina · ready = marcada como lista en el KDS. */
export type LineStatus = "draft" | "sent" | "ready";

export interface TicketLine {
  id: Id;
  menuItemId: Id | null;
  name: string;
  priceCents: Cents;
  qty: number;
  station: Station;
  note: string | null;
  status: LineStatus;
  sentAt: IsoDateTime | null;
  readyAt: IsoDateTime | null;
}

export interface Ticket {
  id: Id;
  tableId: Id;
  waiterStaffId: Id | null;
  openedAt: IsoDateTime;
  lastSentAt: IsoDateTime | null;
  lines: TicketLine[];
}

// ─── Caja ─────────────────────────────────────────────────────────────────────

export type PayMethod = "card" | "cash" | "mixed";

/** Pedido cobrado: el cobro y las líneas tal como se cobraron (para revisar o reimprimir el ticket). */
export interface ClosedOrder {
  payment: Payment;
  /** Vacío si el cobro no tiene comanda asociada (p. ej. datos antiguos). */
  lines: TicketLine[];
  openedAt: IsoDateTime | null;
  waiterStaffId: Id | null;
}

export interface Payment {
  id: Id;
  shiftId: Id;
  ticketId: Id | null;
  tableLabel: string;
  method: PayMethod;
  subtotalCents: Cents;
  tipCents: Cents;
  cardCents: Cents;
  cashCents: Cents;
  totalCents: Cents;
  staffId: Id | null;
  paidAt: IsoDateTime;
}

export interface Shift {
  id: Id;
  openedAt: IsoDateTime;
  closedAt: IsoDateTime | null;
  tipSplitMode: TipSplitMode | null;
}

export interface TipAllocation {
  staffId: Id;
  shareCents: Cents;
}

export interface ShiftClosure {
  shift: Shift;
  totals: CashSummary;
  allocations: TipAllocation[];
}

export interface CashSummary {
  cashCents: Cents;
  cardCents: Cents;
  tipsCents: Cents;
  closedTables: number;
}

// ─── Equipo y fichajes ────────────────────────────────────────────────────────

/** Empleado tal y como lo ve el cliente: el hash del PIN nunca sale del servidor. */
export interface Staff {
  id: Id;
  fullName: string;
  role: StaffRole;
  /** Peso para el reparto de propinas "por peso" (1 = normal). */
  weight: number;
  active: boolean;
}

export type ClockAction = "in" | "pause" | "resume" | "out";

export interface TimeEntry {
  id: Id;
  staffId: Id;
  action: ClockAction;
  at: IsoDateTime;
  /** Si es una corrección manual, motivo obligatorio (requisito para gestoría). */
  correctionReason: string | null;
}

// ─── Dispositivos ─────────────────────────────────────────────────────────────

export interface BoundDevice {
  id: Id;
  label: string;
  role: DeviceRole;
  /** Enlace/QR con el que se vinculó (null si ese enlace ya no existe). */
  linkId: Id | null;
  lastSeenAt: IsoDateTime | null;
  batteryPct: number | null;
  charging: boolean | null;
  revokedAt: IsoDateTime | null;
}

/**
 * printed   = QR para imprimir y pegar en barra/cocina: no caduca, hay uno activo por rol,
 *             el gerente puede volver a verlo para reimprimirlo y renovarlo cuando quiera.
 * temporary = enlace para enviar (p. ej. por WhatsApp): caduca y no se puede volver a ver.
 */
export type DeviceLinkKind = "printed" | "temporary";

export interface DeviceLink {
  id: Id;
  label: string;
  role: DeviceRole;
  kind: DeviceLinkKind;
  /** null en los QR impresos (no caducan; se invalidan renovándolos). */
  expiresAt: IsoDateTime | null;
  revokedAt: IsoDateTime | null;
  usedAt: IsoDateTime | null;
  createdAt: IsoDateTime;
}

/** Enlace con su URL de vinculación (el token solo se entrega al gerente o al crearlo). */
export interface CreatedDeviceLink {
  link: DeviceLink;
  token: string;
  url: string;
}

export interface LinkRevocation {
  /** Dispositivos desconectados como consecuencia (los que entraron con ese QR/enlace). */
  revokedDeviceIds: Id[];
}

export interface LinkRotation extends LinkRevocation {
  created: CreatedDeviceLink;
  /** QR impresos anteriores que dejan de funcionar. */
  revokedLinkIds: Id[];
}

/**
 * Solicitud creada al escanear el QR de gerente. No da acceso por sí sola: se confirma
 * con el código enviado al email del dueño o con la aprobación de un gerente conectado.
 */
export type ManagerBindStatus = "pending" | "approved" | "rejected" | "expired";

export interface ManagerBindRequest {
  id: Id;
  /** Nombre que el dispositivo se ha puesto (p. ej. «Portátil oficina»). */
  label: string;
  status: ManagerBindStatus;
  /** Email del dueño enmascarado (d***@gmail.com), para que el dispositivo sepa dónde mirar. */
  sentTo: string;
  createdAt: IsoDateTime;
  expiresAt: IsoDateTime;
  /** Dispositivo creado al aprobarse (solo visible para quien hizo la solicitud). */
  deviceId: Id | null;
}

export type RedeemResult =
  | { status: "bound"; device: BoundDevice }
  | { status: "pending_approval"; request: ManagerBindRequest };

/** Minutos que dura una solicitud de gerente y su código. */
export const MANAGER_BIND_TTL_MINUTES = 10;
/** Intentos de código permitidos antes de anular la solicitud. */
export const MANAGER_BIND_MAX_CODE_ATTEMPTS = 5;
/** PIN: fallos seguidos permitidos y minutos de bloqueo al superarlos. */
export const PIN_MAX_FAILURES = 5;
export const PIN_LOCK_MINUTES = 15;

export function maskEmail(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  if (!domain) return "***";
  return `${user.slice(0, 1)}***@${domain}`;
}

export type LinkStatus = "active" | "expired" | "revoked";

export function linkStatus(link: Pick<DeviceLink, "revokedAt" | "expiresAt">, now: number = Date.now()): LinkStatus {
  if (link.revokedAt) return "revoked";
  if (link.expiresAt && Date.parse(link.expiresAt) <= now) return "expired";
  return "active";
}
