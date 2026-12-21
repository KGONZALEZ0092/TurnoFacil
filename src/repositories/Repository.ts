import type { Reservation, ReservationInput, ReservationStatus } from "../domain/reservations";
import type { GuestRequest, TableMenuLink } from "../domain/guest";
import type {
  ClosedOrder,
  BoundDevice,
  CashSummary,
  ClockAction,
  Cents,
  CreatedDeviceLink,
  LinkRevocation,
  LinkRotation,
  DeviceLink,
  DeviceRole,
  ManagerBindRequest,
  RedeemResult,
  TemporaryLinkRole,
  FloorElement,
  Id,
  IsoDateTime,
  MenuItem,
  PayMethod,
  Payment,
  Restaurant,
  RestaurantSettings,
  Shift,
  ShiftClosure,
  Staff,
  StaffRole,
  TableGroup,
  TableStatus,
  Ticket,
  TimeEntry,
  TipSplitMode,
  Zone,
} from "../domain/types";
import type { MenuItemInput, ModifierPick } from "../domain/menu";
import type { Course } from "../domain/types";
import type { LocalDate, RotaShift, RotaShiftInput, ShiftSwapRequest, ShiftSwapResolution } from "../domain/rota";
import type { SessionCorrection } from "../domain/timeReport";

/**
 * Contrato único de acceso a datos. La UI solo habla con esta interfaz, así
 * que cualquier pantalla funciona igual en demo (memoria) y en producción
 * (Supabase).
 *
 * Cada instancia está ligada a UN local (`restaurantId`): todas las
 * operaciones quedan acotadas a él, sin posibilidad de mezclar datos entre
 * locales desde la UI.
 */
export interface Repository {
  readonly kind: "demo" | "supabase";
  readonly restaurantId: Id;

  // Local
  getRestaurant(): Promise<Restaurant>;
  updateSettings(patch: Partial<RestaurantSettings>): Promise<Restaurant>;

  // Plano
  listZones(): Promise<Zone[]>;
  /**
   * Foto de fondo de una zona (solo gerente): `image` (JPEG/PNG/WebP, máx. 2 MB; la UI la reduce antes)
   * la pone, `null` la quita; `opacity` (10–100) cambia su transparencia.
   */
  setZoneBackground(zoneId: Id, input: { image?: Blob | null; opacity?: number }): Promise<Zone>;
  listFloorElements(zoneId?: Id): Promise<FloorElement[]>;
  /** Guarda el plano completo de una zona (alta, cambios y bajas). Rechaza borrar mesas con comanda abierta. */
  saveFloorLayout(zoneId: Id, elements: FloorElement[]): Promise<FloorElement[]>;
  setTableStatus(tableId: Id, status: TableStatus): Promise<void>;
  /** Rechaza el borrado si la mesa tiene comanda abierta. */
  deleteFloorElement(elementId: Id): Promise<void>;
  listTableGroups(): Promise<TableGroup[]>;
  createTableGroup(memberIds: Id[]): Promise<TableGroup>;
  dissolveTableGroup(groupId: Id): Promise<void>;

  // Carta (alta/baja/precios: solo gerente)
  /** Carta para pedir: solo productos disponibles. Con `includeUnavailable`, también los agotados (para el gerente). */
  listMenuItems(opts?: { includeUnavailable?: boolean }): Promise<MenuItem[]>;
  /** Crea o edita un producto. Cambiar el precio no afecta a lo ya pedido (las líneas guardan su precio). */
  upsertMenuItem(input: MenuItemInput): Promise<MenuItem>;
  /** Quita el producto de la carta. Las comandas que ya lo tenían lo conservan con su nombre y precio. */
  deleteMenuItem(menuItemId: Id): Promise<void>;

  // Comandas
  listOpenTickets(): Promise<Ticket[]>;
  getOpenTicket(tableId: Id): Promise<Ticket | null>;
  /**
   * Añade una unidad del producto como borrador (agrupa con un borrador igual: mismas opciones, nota y tiempo).
   * Las opciones se validan contra la carta y fijan el precio. Marca la mesa como ocupada.
   */
  addLine(tableId: Id, menuItemId: Id, opts?: AddLineOptions): Promise<Ticket>;
  /** Cambia el tiempo (primeros/segundos/postres) de una línea aún en borrador. */
  setLineCourse(lineId: Id, course: Course | null): Promise<Ticket>;
  /** «Marchar»: las líneas retenidas de ese tiempo pasan a cocina. */
  fireCourse(tableId: Id, course: Course): Promise<Ticket>;
  /** El camarero ha recogido/servido una línea lista. */
  markLineServed(lineId: Id): Promise<void>;
  /** Comensales de la mesa (abre la comanda si no la hay). */
  setGuests(tableId: Id, guests: number | null): Promise<Ticket>;
  /**
   * Invitar, quitar la invitación o anular una línea enviada, con motivo. Solo gerente: desde otro
   * dispositivo hace falta el PIN de un gerente (vale solo para esta acción).
   */
  adjustLine(input: LineAdjustment): Promise<Ticket>;
  /** Descuento (0–100 %) sobre la comanda, con motivo. Mismo permiso que `adjustLine`. */
  setDiscount(input: { tableId: Id; pct: number; reason: string; managerPin?: string }): Promise<Ticket>;
  /** Cambia la cantidad de una línea en borrador; qty 0 la elimina. */
  setDraftLineQty(lineId: Id, qty: number): Promise<Ticket>;
  /** Envía los borradores de la mesa a barra/cocina. */
  sendDraftLines(tableId: Id): Promise<Ticket>;
  markLineReady(lineId: Id): Promise<void>;
  reopenLine(lineId: Id): Promise<void>;

  // Caja
  getCurrentShift(): Promise<Shift>;
  listShiftPayments(shiftId?: Id): Promise<Payment[]>;
  getCashSummary(shiftId?: Id): Promise<CashSummary>;
  /**
   * Cobro atómico: registra el pago; si con él queda todo pagado, cierra la comanda, deshace uniones y
   * deja la mesa "por limpiar". Con `part` se cobra solo una parte (cuenta dividida).
   */
  checkoutTable(input: CheckoutInput): Promise<Payment>;
  /** Pedidos cobrados en [from, to] (por hora de cobro), del más reciente al más antiguo. */
  listClosedOrders(range: { from: IsoDateTime; to: IsoDateTime }): Promise<ClosedOrder[]>;
  /** Calcula el reparto de propinas con las horas fichadas en el turno actual (vista previa, no guarda nada). */
  previewTipDistribution(mode: TipSplitMode): Promise<ShiftClosure>;
  /** Cierra el turno, guarda el reparto de propinas y abre uno nuevo. Solo gerente. */
  closeShift(mode: TipSplitMode): Promise<ShiftClosure>;

  // Equipo y fichajes
  listStaff(): Promise<Staff[]>;
  /**
   * Comprueba un PIN. En producción se valida en servidor contra un hash; nunca se descarga el PIN.
   * Con `managerOnly`, solo vale el PIN de un gerente/dueño (y desbloquea un dispositivo de gerente).
   * Tras `PIN_MAX_FAILURES` fallos seguidos se bloquea `PIN_LOCK_MINUTES` y lanza `forbidden`.
   */
  verifyPin(pin: string, opts?: { managerOnly?: boolean }): Promise<Staff | null>;
  /** «Bloquear PIN»: un dispositivo de gerente pierde los permisos hasta el siguiente PIN de gerente. */
  lockSession(): Promise<void>;
  upsertStaff(input: StaffInput): Promise<Staff>;
  setStaffPin(staffId: Id, pin: string): Promise<void>;
  /**
   * Ficha entrada, pausa, reanudar o salida. `at`: hora real de un fichaje hecho sin conexión
   * (cola offline): se acepta hasta `CLOCK_MAX_BACKDATE_HOURS` atrás, nunca en el futuro ni antes
   * del fichaje anterior.
   */
  clock(staffId: Id, action: ClockAction, opts?: { at?: IsoDateTime }): Promise<TimeEntry>;
  listTimeEntries(range: { from: IsoDateTime; to: IsoDateTime; staffId?: Id }): Promise<TimeEntry[]>;
  /**
   * Kiosco de fichaje (tablet compartida): comprueba el PIN y ficha en un solo paso en servidor.
   * Cuenta como intento de PIN (bloqueo tras 5 fallos). Exige conexión.
   */
  clockByPin(pin: string, action: ClockAction): Promise<{ staff: Pick<Staff, "id" | "fullName">; entry: TimeEntry }>;
  /** Solo gerente: corrige una jornada (o añade una que no se fichó) con motivo obligatorio. */
  correctWorkSession(input: SessionCorrection): Promise<void>;

  // Cuadrante (turnos planificados; editar: solo gerente)
  /** Turnos entre dos días (incluidos), por fecha del cuadrante. */
  listRotaShifts(range: { from: LocalDate; to: LocalDate }): Promise<RotaShift[]>;
  /** Asigna (o cambia) un turno. No admite dos turnos iguales de la misma persona el mismo día. */
  upsertRotaShift(input: RotaShiftInput): Promise<RotaShift>;
  deleteRotaShift(shiftId: Id): Promise<void>;
  /** Pedir (o retirar) un cambio de turno propio, identificándose con PIN (kiosco). */
  requestShiftSwap(input: ShiftSwapRequest): Promise<RotaShift>;
  /** Solo gerente: aprobar (el turno pasa a otra persona) o rechazar un cambio pedido. */
  resolveShiftSwap(input: ShiftSwapResolution): Promise<RotaShift>;

  // Reservas y lista de espera (sala y gerente)
  /** Reservas con hora dentro del rango y, además, toda la lista de espera activa. */
  listReservations(range: { from: IsoDateTime; to: IsoDateTime }): Promise<Reservation[]>;
  /** Crea o cambia una reserva (o alguien en lista de espera). Rechaza mesas ya reservadas a esa hora. */
  upsertReservation(input: ReservationInput): Promise<Reservation>;
  /** No vino, cancelada o volver a activa. */
  setReservationStatus(id: Id, status: Exclude<ReservationStatus, "seated">): Promise<Reservation>;
  /** Sienta la reserva en una mesa: la mesa pasa a ocupada con los comensales anotados. */
  seatReservation(id: Id, tableId: Id): Promise<Reservation>;

  // Carta QR en las mesas (pedidos del cliente)
  /** QR de la carta de cada mesa (los crea si faltan). Solo gerente. */
  listTableMenuLinks(): Promise<TableMenuLink[]>;
  /** QR nuevo para la mesa: el anterior deja de funcionar. Solo gerente. */
  renewTableMenuLink(tableId: Id): Promise<TableMenuLink>;
  /** Pedidos y avisos de clientes sin atender (y los de los últimos minutos, para la sala). */
  listGuestRequests(): Promise<GuestRequest[]>;
  /**
   * Sala atiende una petición: `accept` pasa el pedido a la comanda y lo envía a barra/cocina;
   * `reject` lo descarta; `done` marca atendido un aviso (camarero / cuenta).
   */
  resolveGuestRequest(id: Id, action: "accept" | "reject" | "done", opts?: { staffId?: Id }): Promise<void>;

  // Dispositivos y QR de vinculación (gestión: solo gerente)
  listDevices(): Promise<BoundDevice[]>;
  revokeDevice(deviceId: Id): Promise<void>;
  /** Por defecto solo los activos; con `includeInactive`, también caducados y revocados (historial). */
  listDeviceLinks(opts?: { includeInactive?: boolean }): Promise<DeviceLink[]>;
  /** QR impreso activo de un rol, con su URL para mostrarlo o reimprimirlo. */
  getPrintedLink(role: DeviceRole): Promise<CreatedDeviceLink | null>;
  /**
   * Genera un QR impreso nuevo para el rol e invalida el anterior (el papel viejo deja de servir).
   * Con `revokeDevices`, desconecta también los dispositivos que se vincularon con QR impresos anteriores.
   */
  rotatePrintedLink(role: DeviceRole, opts: { revokeDevices: boolean }): Promise<LinkRotation>;
  /** Enlace temporal (para enviar por mensaje). El token solo se puede ver ahora. */
  createTemporaryLink(input: { role: TemporaryLinkRole; label: string; ttlMinutes: number }): Promise<CreatedDeviceLink>;
  revokeDeviceLink(linkId: Id, opts?: { revokeDevices?: boolean }): Promise<LinkRevocation>;
  /**
   * El dispositivo escanea un QR/enlace. Sala y cocina quedan vinculados al momento;
   * el QR de gerente solo crea una solicitud pendiente de segunda barrera.
   */
  redeemDeviceLink(token: string, deviceLabel: string): Promise<RedeemResult>;
  /** Desde el dispositivo que pidió acceso: confirma con el código enviado al email del dueño. */
  confirmManagerBinding(requestId: Id, code: string): Promise<BoundDevice>;
  /** Desde el dispositivo que pidió acceso: estado de su solicitud (y el dispositivo si ya se aprobó). */
  getManagerBindRequest(requestId: Id): Promise<{ request: ManagerBindRequest; device: BoundDevice | null }>;
  /** Solicitudes de gerente pendientes (solo gerente). */
  listManagerBindRequests(): Promise<ManagerBindRequest[]>;
  /** Un gerente conectado aprueba o rechaza una solicitud. */
  decideManagerBindRequest(requestId: Id, approve: boolean): Promise<void>;

  /** Notifica cambios (Realtime en Supabase, eventos locales en demo). Devuelve la función para darse de baja. */
  subscribe(listener: ChangeListener): () => void;
}

/** Máximo retraso aceptado para un fichaje hecho sin conexión. */
export const CLOCK_MAX_BACKDATE_HOURS = 12;

export interface CheckoutInput {
  tableId: Id;
  method: PayMethod;
  tipCents: Cents;
  /** Solo en pago mixto. */
  cardCents?: Cents;
  /** Efectivo entregado (para validar que el cobro está saldado). */
  cashGivenCents?: Cents;
  staffId?: Id;
  /**
   * Identificador de la operación (lo genera el cliente). Si el cobro se reintenta con el
   * mismo id (p. ej. desde la cola offline), el servidor no lo registra dos veces.
   */
  clientOpId?: string;
  /** Cuenta dividida: unidades concretas o un importe (sin propina). Sin `part` se cobra todo lo pendiente. */
  part?: { lines: { lineId: Id; qty: number }[] } | { amountCents: Cents };
}

export interface AddLineOptions {
  note?: string;
  staffId?: Id;
  modifiers?: ModifierPick[];
  /** undefined = el tiempo por defecto del producto. */
  course?: Course | null;
}

export interface LineAdjustment {
  lineId: Id;
  action: "comp" | "uncomp" | "void";
  reason: string;
  /** PIN de un gerente si quien lo hace no es gerente. */
  managerPin?: string;
}

export interface StaffInput {
  id?: Id;
  fullName: string;
  role: StaffRole;
  weight?: number;
  active?: boolean;
}

export type ChangedEntity =
  | "restaurant"
  | "floor"
  | "groups"
  | "tickets"
  | "payments"
  | "shift"
  | "staff"
  | "time_entries"
  | "devices"
  | "menu"
  | "rota"
  | "reservations"
  | "guest_requests";

export type ChangeListener = (entity: ChangedEntity) => void;

export type RepositoryErrorCode = "not_found" | "forbidden" | "conflict" | "invalid" | "network";

export class RepositoryError extends Error {
  constructor(
    public readonly code: RepositoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RepositoryError";
  }
}

export const isValidPin = (pin: string): boolean => /^\d{4}$/.test(pin);
