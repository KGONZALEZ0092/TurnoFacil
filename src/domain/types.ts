import type { GuestOrderingMode } from "./guest";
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
  /** Carta QR en las mesas: qué puede hacer el cliente (ver `domain/guest`). */
  guestOrdering: GuestOrderingMode;
}

export type RestaurantSettings = Pick<Restaurant, "name" | "alertMinutes" | "hasKitchenDisplay" | "tipSplitMode" | "guestOrdering">;

// ─── Plano ────────────────────────────────────────────────────────────────────

export interface Zone {
  id: Id;
  name: string;
  sortOrder: number;
  /** Foto o plano de fondo de la zona (se estira al lienzo para que las mesas, en %, casen igual en cualquier pantalla). */
  backgroundUrl: string | null;
  /** Opacidad de la foto de fondo (10–100). */
  backgroundOpacity: number;
}

export type ElementShape = "square" | "rect" | "circle" | "bar" | "wall" | "column";
/** Color del elemento en el plano (en servicio, el relleno de las mesas sigue mostrando su estado). */
export type ElementStyle = "standard" | "wood" | "contrast" | "blue" | "green" | "terracotta" | "purple" | "grey" | "sand";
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

/** Los 14 alérgenos de declaración obligatoria (Reglamento UE 1169/2011). */
export type Allergen =
  | "gluten" | "crustaceans" | "eggs" | "fish" | "peanuts" | "soy" | "milk"
  | "nuts" | "celery" | "mustard" | "sesame" | "sulphites" | "lupin" | "molluscs";

export interface MenuItem {
  id: Id;
  name: string;
  category: MenuCategory;
  priceCents: Cents;
  station: Station;
  active: boolean;
  sortOrder: number;
  allergens: Allergen[];
  /** Opciones al pedir (punto de la carne, tamaño, extras con suplemento). */
  modifierGroups: ModifierGroup[];
  /** Tiempo por defecto al pedirlo (null = sin tiempo, p. ej. bebidas). */
  course: Course | null;
}

/** Primeros, segundos y postres. Los tiempos 2 y 3 esperan a «Marchar» para salir en cocina. */
export type Course = 1 | 2 | 3;

export interface ModifierOption {
  id: Id;
  name: string;
  /** Suplemento por unidad (0 si no cambia el precio). */
  priceCents: Cents;
}

export interface ModifierGroup {
  id: Id;
  /** p. ej. «Punto», «Tamaño», «Extras». */
  name: string;
  /** Mínimo de opciones a elegir (1 = obligatorio). */
  min: number;
  /** Máximo de opciones (1 = una sola). */
  max: number;
  options: ModifierOption[];
}

/** Opción elegida, copiada en la línea (cambiar la carta no altera lo pedido). */
export interface LineModifier {
  groupId: Id;
  optionId: Id;
  groupName: string;
  name: string;
  priceCents: Cents;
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
  /** Copia de los alérgenos del producto al pedirlo (sale en cocina y en el ticket). */
  allergens: Allergen[];
  /** Opciones elegidas; `priceCents` ya incluye sus suplementos. */
  modifiers: LineModifier[];
  course: Course | null;
  /** Cuándo puede empezar cocina. Null en una línea enviada = tiempo retenido hasta «Marchar». */
  firedAt: IsoDateTime | null;
  /** El camarero la ha recogido/servido. */
  servedAt: IsoDateTime | null;
  /** Invitación: no se cobra. */
  compReason: string | null;
  /** Anulada después de enviarse: no se cobra ni se cocina, pero queda registrada. */
  voidReason: string | null;
  /** Unidades ya cobradas en una cuenta dividida. */
  paidQty: number;
}

export interface Ticket {
  id: Id;
  tableId: Id;
  waiterStaffId: Id | null;
  openedAt: IsoDateTime;
  lastSentAt: IsoDateTime | null;
  lines: TicketLine[];
  /** Comensales sentados (para el ticket medio por persona). */
  guests: number | null;
  /** Descuento sobre toda la comanda (0–100 %), con su motivo. */
  discountPct: number;
  discountReason: string | null;
  /** Ya cobrado en cobros parciales (sin propinas). */
  paidCents: Cents;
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
  /** Comensales y descuento de la comanda (si se conocen). */
  guests?: number | null;
  discountPct?: number;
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
