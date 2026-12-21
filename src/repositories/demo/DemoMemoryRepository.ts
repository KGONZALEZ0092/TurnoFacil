import { computeSettlement, linesSubtotal, summarizePayments } from "../../domain/checkout";
import { isServiceable, normalizeElement, validateZoneBackground } from "../../domain/floor";
import { distributeTips } from "../../domain/tips";
import {
  buildRotaShift,
  validateRotaShiftInput,
  validateSwapApproval,
  validateSwapRequest,
  type LocalDate,
  type RotaShift,
  type RotaShiftInput,
  type ShiftSwapRequest,
  type ShiftSwapResolution,
} from "../../domain/rota";
import { MAX_GUESTS, defaultCourse, resolveModifiers, sameModifiers, sortMenu, validateMenuItemInput, type MenuItemInput } from "../../domain/menu";
import { MAX_DISCOUNT_PCT, MIN_ADJUST_REASON, firesOnSend, isHeld, makeLine, makeTicket, planCheckout } from "../../domain/order";
import { ALLOWED_CLOCK_ACTIONS, clockStateOf, workedHoursByStaff } from "../../domain/timeTracking";
import { buildWorkSessions, sessionIdOf, validateSessionCorrection, type SessionCorrection } from "../../domain/timeReport";
import {
  linkStatus,
  maskEmail,
  MANAGER_BIND_MAX_CODE_ATTEMPTS,
  MANAGER_BIND_TTL_MINUTES,
  PIN_LOCK_MINUTES,
  PIN_MAX_FAILURES,
} from "../../domain/types";
import type {
  BoundDevice,
  CashSummary,
  ClosedOrder,
  ClockAction,
  Course,
  CreatedDeviceLink,
  DeviceLink,
  DeviceRole,
  FloorElement,
  Id,
  IsoDateTime,
  LinkRevocation,
  LinkRotation,
  ManagerBindRequest,
  MenuItem,
  RedeemResult,
  Payment,
  Restaurant,
  RestaurantSettings,
  Shift,
  ShiftClosure,
  Staff,
  TableGroup,
  TableStatus,
  TemporaryLinkRole,
  Ticket,
  TimeEntry,
  TipSplitMode,
  Zone,
} from "../../domain/types";
import {
  CLOCK_MAX_BACKDATE_HOURS,
  RepositoryError,
  isValidPin,
  type ChangeListener,
  type ChangedEntity,
  type AddLineOptions,
  type CheckoutInput,
  type LineAdjustment,
  type Repository,
  type StaffInput,
} from "../Repository";
import {
  reservationConflicts,
  sortReservations,
  validateReservation,
  type Reservation,
  type ReservationInput,
  type ReservationStatus,
} from "../../domain/reservations";
import { createDemoState, createNewRestaurantState, type DemoEmail, type DemoState } from "./seed";
import { formatActivationCode, normalizeActivationCode, validateOnboardingInput, type OnboardingInput } from "../../domain/onboarding";
import type { ActivationResult, OnboardingService } from "../Onboarding";
import type { GuestMenuService, GuestOrderResult } from "../GuestMenu";
import {
  guestRateCheck,
  newGuestToken,
  validateGuestCart,
  isGuestMode,
  type GuestCartItem,
  type GuestMenu,
  type GuestRequest,
  type GuestRequestStatus,
  type TableMenuLink,
} from "../../domain/guest";

/** La demo guarda la foto de fondo en memoria como data URL. */
async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(bin)}`;
}

const PRINTED_LABEL: Record<DeviceRole, string> = { waiter: "QR Sala", kitchen: "QR Cocina / Barra", manager: "QR Gerente" };
const DEFAULT_DEVICE_LABEL: Record<DeviceRole, string> = { waiter: "Móvil sala", kitchen: "Pantalla cocina", manager: "Dispositivo gerente" };

export interface DemoRepositoryOptions {
  /** Estado inicial (por defecto, "Bar La Esquina"). */
  state?: DemoState;
  /** Reloj inyectable para tests. */
  now?: () => number;
  /** Origen para construir las URLs de vinculación. */
  linkBaseUrl?: string;
}

const clone = <T,>(value: T): T => structuredClone(value);

/**
 * Implementación en memoria para la demo guiada en el propio bar: sin
 * internet, sin backend y sin tocar datos reales. Reproduce las mismas
 * reglas de negocio que el servidor (validaciones, cobro atómico, reparto
 * de propinas) para que la demo se comporte igual que producción.
 */
export class DemoMemoryRepository implements Repository, OnboardingService, GuestMenuService {
  readonly kind = "demo" as const;

  private state: DemoState;
  private readonly listeners = new Set<ChangeListener>();
  private readonly now: () => number;
  private readonly linkBaseUrl: string;
  private seq = 0;

  constructor(options: DemoRepositoryOptions = {}) {
    this.state = options.state ?? createDemoState();
    this.now = options.now ?? Date.now;
    this.linkBaseUrl = options.linkBaseUrl ?? "https://turnofacil.es";
  }

  /** En demo el local puede cambiar (alta de un local nuevo o «Resetear demo»). */
  get restaurantId(): Id {
    return this.state.restaurant.id;
  }

  /** Códigos de activación de un solo uso ya gastados en esta sesión (sobreviven a «Resetear demo»). */
  private readonly usedActivationCodes = new Set<string>();
  /** Contador de códigos emitidos (en producción: secuencia de la base de datos al cobrar). */
  private issuedActivationCodes = 0;
  /** Cobros ya registrados por identificador de operación (reintentos de la cola offline). */
  private readonly checkoutsByOp = new Map<string, Payment>();

  /**
   * Emite el siguiente código del contador (TF-ALTA-0001, 0002…), como hará el sistema al
   * cobrar la suscripción. En la demo no se liga a un email.
   */
  issueActivationCode(): string {
    this.issuedActivationCodes += 1;
    return formatActivationCode(this.issuedActivationCodes);
  }

  /** Solo demo: el código emitido que aún no se ha usado (o uno nuevo), para enseñar el alta. */
  demoActivationCode(): string {
    for (let n = 1; n <= this.issuedActivationCodes; n++) {
      const code = formatActivationCode(n);
      if (!this.usedActivationCodes.has(code)) return code;
    }
    return this.issueActivationCode();
  }

  /**
   * Alta de un local nuevo: valida el código (un solo uso) y sustituye la demo por un local
   * vacío con zonas base, carta de ejemplo, el dueño con su PIN y los 3 QR impresos.
   */
  async activateRestaurant(input: OnboardingInput): Promise<ActivationResult> {
    const errors = validateOnboardingInput(input);
    const first = Object.values(errors)[0];
    if (first) throw new RepositoryError("invalid", first);
    const code = normalizeActivationCode(input.activationCode);
    const n = Number(code.slice(code.lastIndexOf("-") + 1));
    if (!(n >= 1 && n <= this.issuedActivationCodes)) {
      throw new RepositoryError("forbidden", "Código de activación no válido. Revisa el email de bienvenida o escríbenos.");
    }
    if (this.usedActivationCodes.has(code)) {
      throw new RepositoryError("conflict", "Este código ya se ha usado para dar de alta un local.");
    }
    this.usedActivationCodes.add(code);
    this.state = createNewRestaurantState({
      restaurantId: this.newId("rest"),
      name: input.restaurantName.trim(),
      ownerName: input.ownerName,
      ownerEmail: input.ownerEmail,
      managerPin: input.managerPin,
      tokens: { waiter: this.newToken("waiter"), kitchen: this.newToken("kitchen"), manager: this.newToken("manager") },
      now: this.now(),
    });
    this.emitAll();
    return { restaurantId: this.state.restaurant.id, ownerStaffId: "owner" };
  }

  private emitAll(): void {
    (["restaurant", "floor", "groups", "tickets", "payments", "shift", "staff", "time_entries", "devices", "menu", "rota"] as const).forEach((e) =>
      this.emit(e),
    );
  }

  /** Vuelve al estado inicial de la demo. */
  reset(): void {
    this.state = createDemoState(this.now());
    this.emitAll();
  }

  // ─── utilidades internas ───────────────────────────────────────────────────

  private nowIso(): IsoDateTime {
    return new Date(this.now()).toISOString();
  }

  private newId(prefix: string): Id {
    this.seq += 1;
    return `${prefix}_${this.now().toString(36)}_${this.seq}`;
  }

  private emit(entity: ChangedEntity): void {
    this.listeners.forEach((l) => l(entity));
  }

  private findElement(id: Id): FloorElement {
    const el = this.state.elements.find((e) => e.id === id);
    if (!el) throw new RepositoryError("not_found", "Elemento del plano no encontrado");
    return el;
  }

  private findOpenTicket(tableId: Id): Ticket | undefined {
    return this.state.tickets.find((t) => t.tableId === tableId);
  }

  private findLine(lineId: Id) {
    for (const ticket of this.state.tickets) {
      const line = ticket.lines.find((l) => l.id === lineId);
      if (line) return { ticket, line };
    }
    throw new RepositoryError("not_found", "Línea de comanda no encontrada");
  }

  private assertNoOpenTicket(tableId: Id, label: string): void {
    const t = this.findOpenTicket(tableId);
    if (t && t.lines.length > 0) {
      throw new RepositoryError("conflict", `${label} tiene una comanda abierta: cóbrala antes de borrarla`);
    }
  }

  // ─── Local ─────────────────────────────────────────────────────────────────

  async getRestaurant(): Promise<Restaurant> {
    return clone(this.state.restaurant);
  }

  async updateSettings(patch: Partial<RestaurantSettings>): Promise<Restaurant> {
    if (patch.alertMinutes !== undefined && (!Number.isInteger(patch.alertMinutes) || patch.alertMinutes < 1)) {
      throw new RepositoryError("invalid", "El umbral de demora debe ser un número entero de minutos");
    }
    if (patch.guestOrdering !== undefined && !isGuestMode(patch.guestOrdering)) {
      throw new RepositoryError("invalid", "Modo de carta QR no válido");
    }
    if (patch.name !== undefined && !patch.name.trim()) {
      throw new RepositoryError("invalid", "El nombre del local no puede estar vacío");
    }
    this.state.restaurant = { ...this.state.restaurant, ...patch };
    this.emit("restaurant");
    return clone(this.state.restaurant);
  }

  // ─── Plano ─────────────────────────────────────────────────────────────────

  async listZones(): Promise<Zone[]> {
    return clone([...this.state.zones].sort((a, b) => a.sortOrder - b.sortOrder));
  }

  async setZoneBackground(zoneId: Id, input: { image?: Blob | null; opacity?: number }): Promise<Zone> {
    const zone = this.state.zones.find((z) => z.id === zoneId);
    if (!zone) throw new RepositoryError("not_found", "Zona no encontrada");
    const error = validateZoneBackground(input);
    if (error) throw new RepositoryError("invalid", error);
    // En la demo la foto se queda en memoria (como data URL); en producción va a Storage.
    if (input.image !== undefined) zone.backgroundUrl = input.image ? await blobToDataUrl(input.image) : null;
    if (input.opacity !== undefined) zone.backgroundOpacity = input.opacity;
    this.emit("floor");
    return clone(zone);
  }

  async listFloorElements(zoneId?: Id): Promise<FloorElement[]> {
    return clone(this.state.elements.filter((e) => !zoneId || e.zoneId === zoneId));
  }

  async saveFloorLayout(zoneId: Id, elements: FloorElement[]): Promise<FloorElement[]> {
    if (!this.state.zones.some((z) => z.id === zoneId)) throw new RepositoryError("not_found", "Zona no encontrada");
    if (elements.some((e) => e.zoneId !== zoneId)) throw new RepositoryError("invalid", "Hay elementos de otra zona");

    const incomingIds = new Set(elements.map((e) => e.id));
    const removed = this.state.elements.filter((e) => e.zoneId === zoneId && !incomingIds.has(e.id));
    removed.forEach((e) => this.assertNoOpenTicket(e.id, e.label));

    const current = new Map(this.state.elements.map((e) => [e.id, e]));
    const saved = elements.map((e) => {
      const normalized = normalizeElement({ ...e, id: e.id || this.newId("el") });
      // El estado de servicio lo gobierna la sala, no el editor del plano.
      const prev = current.get(normalized.id);
      return { ...normalized, status: prev?.status ?? "free" };
    });

    this.state.elements = [...this.state.elements.filter((e) => e.zoneId !== zoneId), ...saved];
    this.emit("floor");
    return clone(saved);
  }

  async setTableStatus(tableId: Id, status: TableStatus): Promise<void> {
    const el = this.findElement(tableId);
    if (!isServiceable(el.shape)) throw new RepositoryError("invalid", "Las paredes y columnas no tienen estado");
    el.status = status;
    this.emit("floor");
  }

  async deleteFloorElement(elementId: Id): Promise<void> {
    const el = this.findElement(elementId);
    this.assertNoOpenTicket(el.id, el.label);
    this.state.elements = this.state.elements.filter((e) => e.id !== elementId);
    this.state.groups = this.state.groups
      .map((g) => ({ ...g, memberIds: g.memberIds.filter((id) => id !== elementId) }))
      .filter((g) => g.memberIds.length > 1);
    this.emit("floor");
    this.emit("groups");
  }

  async listTableGroups(): Promise<TableGroup[]> {
    return clone(this.state.groups);
  }

  async createTableGroup(memberIds: Id[]): Promise<TableGroup> {
    const ids = [...new Set(memberIds)];
    if (ids.length < 2) throw new RepositoryError("invalid", "Selecciona al menos dos mesas para unirlas");
    ids.forEach((id) => {
      const el = this.findElement(id);
      if (!isServiceable(el.shape)) throw new RepositoryError("invalid", `${el.label} no es una mesa`);
    });
    if (this.state.groups.some((g) => g.memberIds.some((id) => ids.includes(id)))) {
      throw new RepositoryError("conflict", "Alguna de las mesas ya está unida a otra");
    }
    const group: TableGroup = { id: this.newId("grp"), memberIds: ids, createdAt: this.nowIso() };
    this.state.groups.push(group);
    this.emit("groups");
    return clone(group);
  }

  async dissolveTableGroup(groupId: Id): Promise<void> {
    this.state.groups = this.state.groups.filter((g) => g.id !== groupId);
    this.emit("groups");
  }

  // ─── Carta y comandas ──────────────────────────────────────────────────────

  async listMenuItems(opts: { includeUnavailable?: boolean } = {}): Promise<MenuItem[]> {
    return clone(sortMenu(this.state.menu.filter((m) => opts.includeUnavailable || m.active)));
  }

  async upsertMenuItem(input: MenuItemInput): Promise<MenuItem> {
    const check = validateMenuItemInput(input);
    if (!check.ok) throw new RepositoryError("invalid", check.error);
    const v = check.value;
    const duplicate = this.state.menu.find(
      (m) => m.id !== v.id && m.category === v.category && m.name.toLocaleLowerCase("es") === v.name.toLocaleLowerCase("es"),
    );
    if (duplicate) throw new RepositoryError("conflict", `Ya hay un «${duplicate.name}» en esa categoría`);

    if (v.id) {
      const item = this.state.menu.find((m) => m.id === v.id);
      if (!item) throw new RepositoryError("not_found", "Producto no encontrado");
      Object.assign(item, {
        name: v.name,
        category: v.category,
        priceCents: v.priceCents,
        station: v.station,
        active: v.active ?? item.active,
        sortOrder: v.sortOrder ?? item.sortOrder,
        allergens: v.allergens ?? item.allergens,
        modifierGroups: v.modifierGroups ?? item.modifierGroups,
        course: v.course === undefined ? item.course : v.course,
      });
      this.emit("menu");
      return clone(item);
    }
    const sameCategory = this.state.menu.filter((m) => m.category === v.category);
    const item: MenuItem = {
      id: this.newId("mi"),
      name: v.name,
      category: v.category,
      priceCents: v.priceCents,
      station: v.station,
      active: v.active ?? true,
      sortOrder: v.sortOrder ?? Math.max(-1, ...sameCategory.map((m) => m.sortOrder)) + 1,
      allergens: v.allergens ?? [],
      modifierGroups: v.modifierGroups ?? [],
      course: v.course === undefined ? defaultCourse(v.category) : v.course,
    };
    this.state.menu.push(item);
    this.emit("menu");
    return clone(item);
  }

  async deleteMenuItem(menuItemId: Id): Promise<void> {
    if (!this.state.menu.some((m) => m.id === menuItemId)) throw new RepositoryError("not_found", "Producto no encontrado");
    this.state.menu = this.state.menu.filter((m) => m.id !== menuItemId);
    // Las líneas ya pedidas conservan nombre y precio; solo pierden el vínculo con la carta.
    this.state.tickets.forEach((t) => t.lines.forEach((l) => {
      if (l.menuItemId === menuItemId) l.menuItemId = null;
    }));
    this.emit("menu");
  }

  async listOpenTickets(): Promise<Ticket[]> {
    return clone(this.state.tickets);
  }

  async getOpenTicket(tableId: Id): Promise<Ticket | null> {
    const t = this.findOpenTicket(tableId);
    return t ? clone(t) : null;
  }

  private openTicketFor(tableId: Id, staffId?: Id): Ticket {
    const table = this.findElement(tableId);
    if (!isServiceable(table.shape)) throw new RepositoryError("invalid", "Solo se pueden pedir comandas en mesas o barras");
    let ticket = this.findOpenTicket(tableId);
    if (!ticket) {
      ticket = makeTicket({ id: this.newId("tk"), tableId, waiterStaffId: staffId ?? null, openedAt: this.nowIso() });
      this.state.tickets.push(ticket);
    }
    // Pedir en una mesa libre o recién cobrada (por limpiar) la marca como ocupada.
    if (table.status === "free" || table.status === "cleaning") {
      table.status = "occupied";
      this.emit("floor");
    }
    return ticket;
  }

  async addLine(tableId: Id, menuItemId: Id, opts: AddLineOptions = {}): Promise<Ticket> {
    const table = this.findElement(tableId);
    if (!isServiceable(table.shape)) throw new RepositoryError("invalid", "Solo se pueden pedir comandas en mesas o barras");
    const item = this.state.menu.find((m) => m.id === menuItemId && m.active);
    if (!item) throw new RepositoryError("not_found", "Producto no disponible");
    const resolved = resolveModifiers(item, opts.modifiers ?? []);
    if (!resolved.ok) throw new RepositoryError("invalid", resolved.error);
    const course = opts.course === undefined ? item.course : opts.course;

    const ticket = this.openTicketFor(tableId, opts.staffId);
    const note = opts.note?.trim() || null;
    const existing = ticket.lines.find(
      (l) => l.status === "draft" && l.menuItemId === item.id && l.note === note && l.course === course && sameModifiers(l.modifiers, resolved.modifiers),
    );
    if (existing) {
      existing.qty += 1;
    } else {
      ticket.lines.push(
        makeLine({
          id: this.newId("ln"), menuItemId: item.id, name: item.name, priceCents: resolved.unitPriceCents, qty: 1, station: item.station,
          note, status: "draft", allergens: [...item.allergens], modifiers: resolved.modifiers, course,
        }),
      );
    }
    this.emit("tickets");
    return clone(ticket);
  }

  async setLineCourse(lineId: Id, course: Course | null): Promise<Ticket> {
    const { ticket, line } = this.findLine(lineId);
    if (line.status !== "draft") throw new RepositoryError("conflict", "La línea ya se envió a barra/cocina");
    if (course !== null && ![1, 2, 3].includes(course)) throw new RepositoryError("invalid", "Tiempo no válido");
    line.course = course;
    this.emit("tickets");
    return clone(ticket);
  }

  async fireCourse(tableId: Id, course: Course): Promise<Ticket> {
    const ticket = this.findOpenTicket(tableId);
    const held = ticket?.lines.filter((l) => isHeld(l) && l.course === course) ?? [];
    if (!ticket || held.length === 0) throw new RepositoryError("invalid", "No hay nada esperando de ese tiempo");
    const at = this.nowIso();
    held.forEach((l) => (l.firedAt = at));
    this.emit("tickets");
    return clone(ticket);
  }

  async markLineServed(lineId: Id): Promise<void> {
    const { line } = this.findLine(lineId);
    if (line.status === "draft") throw new RepositoryError("conflict", "La línea aún no se ha enviado");
    line.servedAt = this.nowIso();
    this.emit("tickets");
  }

  async setGuests(tableId: Id, guests: number | null): Promise<Ticket> {
    if (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS)) {
      throw new RepositoryError("invalid", "Número de comensales no válido");
    }
    const ticket = this.openTicketFor(tableId);
    ticket.guests = guests;
    this.emit("tickets");
    return clone(ticket);
  }

  /** En la demo cualquiera hace de gerente (la pantalla pide PIN a quien no lo es); si viene PIN, se comprueba. */
  private async authorizeManager(managerPin?: string): Promise<void> {
    if (managerPin === undefined) return;
    const staff = await this.verifyPin(managerPin, { managerOnly: true });
    if (!staff) throw new RepositoryError("forbidden", "PIN de gerente no válido");
  }

  async adjustLine(input: LineAdjustment): Promise<Ticket> {
    const reason = input.reason.trim();
    if (input.action !== "uncomp" && reason.length < MIN_ADJUST_REASON) throw new RepositoryError("invalid", "Escribe el motivo");
    await this.authorizeManager(input.managerPin);
    const { ticket, line } = this.findLine(input.lineId);
    if (line.voidReason !== null) throw new RepositoryError("conflict", "La línea ya está anulada");
    if (line.paidQty > 0) throw new RepositoryError("conflict", "Esa línea ya está cobrada en parte");
    if (input.action === "void") {
      if (line.status === "draft") throw new RepositoryError("invalid", "Lo que no se ha enviado se quita sin más");
      line.voidReason = reason;
    } else {
      line.compReason = input.action === "comp" ? reason : null;
    }
    this.emit("tickets");
    return clone(ticket);
  }

  async setDiscount(input: { tableId: Id; pct: number; reason: string; managerPin?: string }): Promise<Ticket> {
    if (!Number.isInteger(input.pct) || input.pct < 0 || input.pct > MAX_DISCOUNT_PCT) throw new RepositoryError("invalid", "Descuento no válido");
    const reason = input.reason.trim();
    if (input.pct > 0 && reason.length < MIN_ADJUST_REASON) throw new RepositoryError("invalid", "Escribe el motivo");
    await this.authorizeManager(input.managerPin);
    const ticket = this.findOpenTicket(input.tableId);
    if (!ticket) throw new RepositoryError("not_found", "La mesa no tiene comanda");
    if (ticket.paidCents > 0) throw new RepositoryError("conflict", "La cuenta ya está cobrada en parte");
    ticket.discountPct = input.pct;
    ticket.discountReason = input.pct > 0 ? reason : null;
    this.emit("tickets");
    return clone(ticket);
  }

  async setDraftLineQty(lineId: Id, qty: number): Promise<Ticket> {
    const { ticket, line } = this.findLine(lineId);
    if (line.status !== "draft") throw new RepositoryError("conflict", "La línea ya se envió a barra/cocina");
    if (!Number.isInteger(qty) || qty < 0) throw new RepositoryError("invalid", "Cantidad no válida");
    if (qty === 0) ticket.lines = ticket.lines.filter((l) => l.id !== lineId);
    else line.qty = qty;
    this.emit("tickets");
    return clone(ticket);
  }

  async sendDraftLines(tableId: Id): Promise<Ticket> {
    const ticket = this.findOpenTicket(tableId);
    if (!ticket || !ticket.lines.some((l) => l.status === "draft")) {
      throw new RepositoryError("invalid", "No hay nada pendiente de enviar");
    }
    const at = this.nowIso();
    const autoReady = !this.state.restaurant.hasKitchenDisplay;
    ticket.lines.forEach((l) => {
      if (l.status === "draft") {
        // Sin pantalla en cocina no hay nada que retener: todo sale ya y se da por listo.
        const fires = autoReady || firesOnSend(l.course);
        l.status = autoReady ? "ready" : "sent";
        l.sentAt = at;
        l.firedAt = fires ? at : null;
        l.readyAt = autoReady ? at : null;
      }
    });
    ticket.lastSentAt = at;
    this.emit("tickets");
    return clone(ticket);
  }

  async markLineReady(lineId: Id): Promise<void> {
    const { line } = this.findLine(lineId);
    if (line.status === "draft") throw new RepositoryError("conflict", "La línea aún no se ha enviado");
    if (line.voidReason !== null) throw new RepositoryError("conflict", "La línea está anulada");
    line.firedAt ??= this.nowIso();
    line.status = "ready";
    line.readyAt = this.nowIso();
    this.emit("tickets");
  }

  async reopenLine(lineId: Id): Promise<void> {
    const { line } = this.findLine(lineId);
    if (line.status !== "ready") return;
    line.status = "sent";
    line.readyAt = null;
    this.emit("tickets");
  }

  // ─── Caja ──────────────────────────────────────────────────────────────────

  async getCurrentShift(): Promise<Shift> {
    return clone(this.state.shift);
  }

  async listShiftPayments(shiftId?: Id): Promise<Payment[]> {
    const id = shiftId ?? this.state.shift.id;
    return clone(this.state.payments.filter((p) => p.shiftId === id).sort((a, b) => b.paidAt.localeCompare(a.paidAt)));
  }

  async getCashSummary(shiftId?: Id): Promise<CashSummary> {
    return summarizePayments(await this.listShiftPayments(shiftId));
  }

  async checkoutTable(input: CheckoutInput): Promise<Payment> {
    const repeated = input.clientOpId ? this.checkoutsByOp.get(`${this.restaurantId}:${input.clientOpId}`) : undefined;
    if (repeated) return clone(repeated);
    const table = this.findElement(input.tableId);
    const ticket = this.findOpenTicket(input.tableId);
    if (!ticket || ticket.lines.length === 0) throw new RepositoryError("invalid", "La mesa no tiene nada que cobrar");
    // Con KDS, lo no enviado no se ha servido. Sin pantalla en cocina se cobra directamente desde la mesa.
    if (this.state.restaurant.hasKitchenDisplay && ticket.lines.some((l) => l.status === "draft")) {
      throw new RepositoryError("conflict", "Hay productos sin enviar: envíalos o elimínalos antes de cobrar");
    }
    const plan = planCheckout(ticket, input.part);
    if (!plan.ok) throw new RepositoryError("invalid", plan.error);
    const subtotalCents = plan.amountCents;
    const settlement = computeSettlement({
      method: input.method,
      subtotalCents,
      tipCents: Math.max(0, Math.round(input.tipCents)),
      cardCents: input.cardCents,
      cashGivenCents: input.cashGivenCents,
    });
    if (!settlement.settled && subtotalCents > 0) throw new RepositoryError("invalid", "El cobro no está completo");

    const payment: Payment = {
      id: this.newId("pay"),
      shiftId: this.state.shift.id,
      ticketId: ticket.id,
      tableLabel: table.label,
      method: input.method,
      subtotalCents,
      tipCents: Math.max(0, Math.round(input.tipCents)),
      cardCents: settlement.cardCents,
      cashCents: settlement.cashCents,
      totalCents: settlement.totalCents,
      staffId: input.staffId ?? ticket.waiterStaffId,
      paidAt: this.nowIso(),
    };
    for (const p of plan.lines) {
      const l = ticket.lines.find((x) => x.id === p.lineId);
      if (l) l.paidQty += p.qty;
    }
    ticket.paidCents += subtotalCents;
    if (!plan.closes) {
      this.state.payments.push(payment);
      if (input.clientOpId) this.checkoutsByOp.set(`${this.restaurantId}:${input.clientOpId}`, clone(payment));
      (["payments", "tickets"] as const).forEach((e) => this.emit(e));
      return clone(payment);
    }
    this.state.payments.push(payment);
    this.state.closedTickets.push(clone(ticket));
    if (input.clientOpId) this.checkoutsByOp.set(`${this.restaurantId}:${input.clientOpId}`, clone(payment));
    this.state.tickets = this.state.tickets.filter((t) => t.id !== ticket.id);
    this.state.groups = this.state.groups.filter((g) => !g.memberIds.includes(table.id));
    table.status = "cleaning";
    (["payments", "tickets", "groups", "floor"] as const).forEach((e) => this.emit(e));
    return clone(payment);
  }

  async listClosedOrders(range: { from: IsoDateTime; to: IsoDateTime }): Promise<ClosedOrder[]> {
    return this.state.payments
      .filter((p) => p.paidAt >= range.from && p.paidAt <= range.to)
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt))
      .map((payment) => {
        const ticket = payment.ticketId ? this.state.closedTickets.find((t) => t.id === payment.ticketId) : undefined;
        return clone({ payment, lines: ticket?.lines ?? [], openedAt: ticket?.openedAt ?? null, waiterStaffId: ticket?.waiterStaffId ?? payment.staffId, guests: ticket?.guests ?? null, discountPct: ticket?.discountPct ?? 0 });
      });
  }

  async previewTipDistribution(mode: TipSplitMode): Promise<ShiftClosure> {
    const shift = this.state.shift;
    const closedAt = this.nowIso();
    const totals = await this.getCashSummary(shift.id);
    const hours = workedHoursByStaff(this.state.timeEntries, shift.openedAt, closedAt);
    const allocations = distributeTips(
      totals.tipsCents,
      this.state.staff.filter((s) => s.active).map((s) => ({ staff: s, hoursWorked: hours.get(s.id) ?? 0 })),
      mode,
    );
    return { shift: { ...clone(shift), closedAt, tipSplitMode: mode }, totals, allocations };
  }

  async closeShift(mode: TipSplitMode): Promise<ShiftClosure> {
    const closure = await this.previewTipDistribution(mode);
    this.state.closedShifts.push(closure.shift);
    this.state.tipAllocations.push(...closure.allocations.map((a) => ({ ...a, shiftId: closure.shift.id })));
    this.state.shift = { id: this.newId("shift"), openedAt: closure.shift.closedAt!, closedAt: null, tipSplitMode: null };
    this.emit("shift");
    this.emit("payments");
    return closure;
  }

  // ─── Equipo y fichajes ─────────────────────────────────────────────────────

  async listStaff(): Promise<Staff[]> {
    return clone(this.state.staff);
  }

  async verifyPin(pin: string, opts: { managerOnly?: boolean } = {}): Promise<Staff | null> {
    const guard = this.state.pinGuard;
    const now = this.now();
    if (guard.lockedUntil !== null && guard.lockedUntil > now) {
      const min = Math.ceil((guard.lockedUntil - now) / 60_000);
      throw new RepositoryError("forbidden", `Demasiados PIN incorrectos. Prueba de nuevo en ${min} min.`);
    }
    if (!isValidPin(pin)) return null; // formato inválido: no cuenta como intento
    const staffId = Object.entries(this.state.pins).find(([, p]) => p === pin)?.[0];
    const member = this.state.staff.find((s) => s.id === staffId && s.active);
    const ok = member && (!opts.managerOnly || member.role === "manager" || member.role === "owner");
    if (!ok) {
      guard.failures += 1;
      if (guard.failures >= PIN_MAX_FAILURES) {
        guard.failures = 0;
        guard.lockedUntil = now + PIN_LOCK_MINUTES * 60_000;
      }
      return null;
    }
    guard.failures = 0;
    guard.lockedUntil = null;
    return clone(member);
  }

  async lockSession(): Promise<void> {
    // En demo no hay permisos de servidor que retirar; en Supabase se cierra el desbloqueo de gerente.
  }

  async upsertStaff(input: StaffInput): Promise<Staff> {
    const fullName = input.fullName.trim();
    if (!fullName) throw new RepositoryError("invalid", "El nombre es obligatorio");
    if (input.id) {
      const member = this.state.staff.find((s) => s.id === input.id);
      if (!member) throw new RepositoryError("not_found", "Empleado no encontrado");
      Object.assign(member, { fullName, role: input.role, weight: input.weight ?? member.weight, active: input.active ?? member.active });
      this.emit("staff");
      return clone(member);
    }
    const member: Staff = { id: this.newId("st"), fullName, role: input.role, weight: input.weight ?? 1, active: input.active ?? true };
    this.state.staff.push(member);
    this.emit("staff");
    return clone(member);
  }

  async setStaffPin(staffId: Id, pin: string): Promise<void> {
    if (!isValidPin(pin)) throw new RepositoryError("invalid", "El PIN debe tener 4 dígitos");
    if (!this.state.staff.some((s) => s.id === staffId)) throw new RepositoryError("not_found", "Empleado no encontrado");
    if (Object.entries(this.state.pins).some(([id, p]) => p === pin && id !== staffId)) {
      throw new RepositoryError("conflict", "Ese PIN ya lo usa otra persona del equipo");
    }
    this.state.pins[staffId] = pin;
  }

  async clock(staffId: Id, action: ClockAction, opts: { at?: IsoDateTime } = {}): Promise<TimeEntry> {
    if (!this.state.staff.some((s) => s.id === staffId)) throw new RepositoryError("not_found", "Empleado no encontrado");
    const current = clockStateOf(this.state.timeEntries, staffId);
    if (!(ALLOWED_CLOCK_ACTIONS[current] as readonly ClockAction[]).includes(action)) {
      throw new RepositoryError("conflict", `No se puede fichar "${action}" en estado "${current}"`);
    }
    const now = this.now();
    const at = opts.at ? Math.min(Date.parse(opts.at), now) : now;
    if (opts.at && (Number.isNaN(at) || Date.parse(opts.at) > now + 120_000 || at < now - CLOCK_MAX_BACKDATE_HOURS * 3_600_000)) {
      throw new RepositoryError("invalid", "La hora del fichaje no es válida (máximo 12 horas atrás)");
    }
    const last = this.state.timeEntries.filter((e) => e.staffId === staffId).reduce((m, e) => Math.max(m, Date.parse(e.at)), -Infinity);
    if (at < last) throw new RepositoryError("invalid", "El fichaje es anterior al último registrado");
    const entry: TimeEntry = { id: this.newId("te"), staffId, action, at: new Date(at).toISOString(), correctionReason: null };
    this.state.timeEntries.push(entry);
    this.emit("time_entries");
    return clone(entry);
  }

  async clockByPin(pin: string, action: ClockAction): Promise<{ staff: Pick<Staff, "id" | "fullName">; entry: TimeEntry }> {
    const staff = await this.verifyPin(pin);
    if (!staff) throw new RepositoryError("forbidden", "PIN no válido");
    const entry = await this.clock(staff.id, action);
    return { staff: { id: staff.id, fullName: staff.fullName }, entry };
  }

  async correctWorkSession(c: SessionCorrection): Promise<void> {
    if (!this.state.staff.some((s) => s.id === c.staffId)) throw new RepositoryError("not_found", "Empleado no encontrado");
    const now = this.now();
    const sessions = buildWorkSessions(this.state.timeEntries.filter((e) => e.staffId === c.staffId), now);
    const current = c.sessionId ? sessions.find((s) => sessionIdOf(s) === c.sessionId) : null;
    if (c.sessionId && !current) throw new RepositoryError("not_found", "Jornada no encontrada");
    const error = validateSessionCorrection(c, current ?? null, sessions.filter((s) => s !== current), now);
    if (error) throw new RepositoryError(error.includes("solapa") ? "conflict" : "invalid", error);
    const reason = c.reason.trim();

    if (current && c.end === null) {
      // Jornada en curso: solo cambia la entrada (las pausas siguen como se ficharon).
      const next = current.entries[1];
      if (next && Date.parse(next.at) <= Date.parse(c.start)) throw new RepositoryError("invalid", "La entrada debe ser anterior a la primera pausa");
      const entry = this.state.timeEntries.find((e) => e.id === current.entries[0].id)!;
      Object.assign(entry, { at: new Date(Date.parse(c.start)).toISOString(), correctionReason: reason });
    } else {
      const drop = new Set(current?.entries.map((e) => e.id) ?? []);
      this.state.timeEntries = this.state.timeEntries.filter((e) => !drop.has(e.id));
      const start = Date.parse(c.start);
      const end = Date.parse(c.end!);
      const at = (ms: number) => new Date(ms).toISOString();
      const add = (action: ClockAction, ms: number, why: string | null) =>
        this.state.timeEntries.push({ id: this.newId("te"), staffId: c.staffId, action, at: at(ms), correctionReason: why });
      add("in", start, reason);
      if (c.breakMinutes > 0) {
        // La pausa se coloca a mitad de jornada: solo importa su duración para el total.
        const pauseAt = start + Math.round((end - start - c.breakMinutes * 60_000) / 2);
        add("pause", pauseAt, null);
        add("resume", pauseAt + c.breakMinutes * 60_000, null);
      }
      add("out", end, reason);
    }
    this.emit("time_entries");
  }

  async listTimeEntries(range: { from: IsoDateTime; to: IsoDateTime; staffId?: Id }): Promise<TimeEntry[]> {
    return clone(
      this.state.timeEntries
        .filter((e) => e.at >= range.from && e.at <= range.to && (!range.staffId || e.staffId === range.staffId))
        .sort((a, b) => a.at.localeCompare(b.at)),
    );
  }

  // ─── Cuadrante ─────────────────────────────────────────────────────────────

  async listRotaShifts(range: { from: LocalDate; to: LocalDate }): Promise<RotaShift[]> {
    return clone(
      this.state.rota
        .filter((s) => s.date >= range.from && s.date <= range.to)
        .sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt)),
    );
  }

  async upsertRotaShift(input: RotaShiftInput): Promise<RotaShift> {
    const error = validateRotaShiftInput(input);
    if (error) throw new RepositoryError("invalid", error);
    if (!this.state.staff.some((s) => s.id === input.staffId)) throw new RepositoryError("not_found", "Empleado no encontrado");
    const duplicate = this.state.rota.find(
      (s) => s.staffId === input.staffId && s.date === input.date && s.slot === input.slot && s.id !== input.id,
    );
    if (duplicate) throw new RepositoryError("conflict", "Esa persona ya tiene ese turno ese día");
    const shift = buildRotaShift(input, input.id ?? this.newId("rota"));
    if (input.id) {
      const i = this.state.rota.findIndex((s) => s.id === input.id);
      if (i < 0) throw new RepositoryError("not_found", "Turno no encontrado");
      // La solicitud de cambio sigue en pie mientras el turno sea de la misma persona.
      if (this.state.rota[i].staffId === shift.staffId) shift.swap = this.state.rota[i].swap ?? null;
      this.state.rota[i] = shift;
    } else {
      this.state.rota.push(shift);
    }
    this.emit("rota");
    return clone(shift);
  }

  // ─── Reservas ──────────────────────────────────────────────────────────────

  async listReservations(range: { from: IsoDateTime; to: IsoDateTime }): Promise<Reservation[]> {
    return clone(
      sortReservations(
        this.state.reservations.filter((r) => (r.at >= range.from && r.at <= range.to) || (r.kind === "walkin" && r.status === "waiting")),
      ),
    );
  }

  private findReservation(id: Id): Reservation {
    const r = this.state.reservations.find((x) => x.id === id);
    if (!r) throw new RepositoryError("not_found", "Reserva no encontrada");
    return r;
  }

  async upsertReservation(input: ReservationInput): Promise<Reservation> {
    const check = validateReservation(input, this.now());
    if (!check.ok) throw new RepositoryError("invalid", check.error);
    const v = check.value;
    for (const t of v.tableIds) {
      const el = this.findElement(t);
      if (!isServiceable(el.shape)) throw new RepositoryError("invalid", "Solo se reservan mesas o barras");
    }
    const conflict = reservationConflicts({ id: v.id, at: v.at, durationMin: v.durationMin, tableIds: v.tableIds }, this.state.reservations)[0];
    if (conflict && v.kind === "booking") {
      const label = this.findElement(conflict.tableIds.find((t) => v.tableIds.includes(t))!).label;
      throw new RepositoryError("conflict", `La mesa ${label} ya está reservada a esa hora (${conflict.name})`);
    }
    let r: Reservation;
    if (v.id) {
      r = this.findReservation(v.id);
      Object.assign(r, { kind: v.kind, name: v.name, phone: v.phone, partySize: v.partySize, at: v.at, durationMin: v.durationMin, tableIds: v.tableIds, note: v.note });
    } else {
      r = {
        id: this.newId("res"), kind: v.kind, name: v.name, phone: v.phone, partySize: v.partySize, at: v.at, durationMin: v.durationMin,
        tableIds: v.tableIds, note: v.note, status: v.kind === "walkin" ? "waiting" : "booked", createdAt: this.nowIso(), seatedAt: null,
      };
      this.state.reservations.push(r);
    }
    this.emit("reservations");
    return clone(r);
  }

  async setReservationStatus(id: Id, status: Exclude<ReservationStatus, "seated">): Promise<Reservation> {
    const r = this.findReservation(id);
    if (status === "waiting" && r.kind !== "walkin") throw new RepositoryError("invalid", "Estado no válido");
    if (status === "booked" && r.kind !== "booking") throw new RepositoryError("invalid", "Estado no válido");
    r.status = status;
    r.seatedAt = null;
    this.emit("reservations");
    return clone(r);
  }

  async seatReservation(id: Id, tableId: Id): Promise<Reservation> {
    const r = this.findReservation(id);
    if (r.status !== "booked" && r.status !== "waiting") throw new RepositoryError("conflict", "Esta reserva ya no está pendiente");
    const table = this.findElement(tableId);
    if (!isServiceable(table.shape)) throw new RepositoryError("invalid", "Elige una mesa");
    if (table.status === "occupied" || table.status === "bill_requested" || this.findOpenTicket(tableId)) {
      throw new RepositoryError("conflict", `La mesa ${table.label} está ocupada`);
    }
    const ticket = this.openTicketFor(tableId);
    ticket.guests = Math.min(MAX_GUESTS, r.partySize);
    r.status = "seated";
    r.seatedAt = this.nowIso();
    if (!r.tableIds.includes(tableId)) r.tableIds = [tableId];
    (["reservations", "tickets", "floor"] as const).forEach((e) => this.emit(e));
    return clone(r);
  }

  async deleteRotaShift(shiftId: Id): Promise<void> {
    this.state.rota = this.state.rota.filter((s) => s.id !== shiftId);
    this.emit("rota");
  }

  async requestShiftSwap(input: ShiftSwapRequest): Promise<RotaShift> {
    const staff = await this.verifyPin(input.pin);
    if (!staff) throw new RepositoryError("forbidden", "PIN no válido");
    const shift = this.state.rota.find((s) => s.id === input.shiftId);
    if (!shift) throw new RepositoryError("not_found", "Turno no encontrado");
    if (input.withdraw) {
      if (shift.staffId !== staff.id) throw new RepositoryError("forbidden", "Ese turno no es tuyo");
      shift.swap = null;
    } else {
      if (input.toStaffId && !this.state.staff.some((s) => s.id === input.toStaffId && s.active)) {
        throw new RepositoryError("not_found", "Empleado no encontrado");
      }
      const error = validateSwapRequest(shift, staff.id, input.toStaffId, input.note, this.now());
      if (error) throw new RepositoryError(shift.staffId !== staff.id ? "forbidden" : "invalid", error);
      shift.swap = { toStaffId: input.toStaffId, note: input.note.trim(), requestedAt: new Date(this.now()).toISOString() };
    }
    this.emit("rota");
    return clone(shift);
  }

  async resolveShiftSwap(input: ShiftSwapResolution): Promise<RotaShift> {
    const shift = this.state.rota.find((s) => s.id === input.shiftId);
    if (!shift) throw new RepositoryError("not_found", "Turno no encontrado");
    if (input.approve) {
      if (input.toStaffId && !this.state.staff.some((s) => s.id === input.toStaffId && s.active)) {
        throw new RepositoryError("not_found", "Empleado no encontrado");
      }
      const error = validateSwapApproval(shift, input.toStaffId, this.state.rota);
      if (error) throw new RepositoryError(error.includes("ya tiene") ? "conflict" : "invalid", error);
      shift.staffId = input.toStaffId!;
    } else if (!shift.swap) {
      throw new RepositoryError("invalid", "Ese turno no tiene ningún cambio pedido");
    }
    shift.swap = null;
    this.emit("rota");
    return clone(shift);
  }

  // ─── Dispositivos y QR ─────────────────────────────────────────────────────

  // ─── Carta QR en las mesas ─────────────────────────────────────────────────

  private menuUrl(token: string): string {
    return `${this.linkBaseUrl}/carta?t=${encodeURIComponent(token)}`;
  }

  async listTableMenuLinks(): Promise<TableMenuLink[]> {
    const out: TableMenuLink[] = [];
    let created = false;
    for (const t of this.state.elements.filter((e) => isServiceable(e.shape))) {
      let link = this.state.tableMenuLinks.find((l) => l.tableId === t.id);
      if (!link) {
        link = { tableId: t.id, token: newGuestToken() };
        this.state.tableMenuLinks.push(link);
        created = true;
      }
      out.push({ tableId: t.id, token: link.token, url: this.menuUrl(link.token) });
    }
    if (created) this.emit("floor");
    return out;
  }

  async renewTableMenuLink(tableId: Id): Promise<TableMenuLink> {
    const table = this.findElement(tableId);
    if (!isServiceable(table.shape)) throw new RepositoryError("invalid", "Solo las mesas y barras tienen QR de carta");
    const token = newGuestToken();
    this.state.tableMenuLinks = [...this.state.tableMenuLinks.filter((l) => l.tableId !== tableId), { tableId, token }];
    // Lo que se pidió con el QR viejo y nadie ha visto se descarta.
    this.state.guestRequests.forEach((r) => {
      if (r.tableId === tableId && r.status === "pending") {
        r.status = "rejected";
        r.resolvedAt = this.nowIso();
      }
    });
    this.emit("guest_requests");
    return { tableId, token, url: this.menuUrl(token) };
  }

  async listGuestRequests(): Promise<GuestRequest[]> {
    const tableIds = new Set(this.state.elements.map((e) => e.id));
    return clone(
      this.state.guestRequests
        .filter((r) => r.status === "pending" && tableIds.has(r.tableId))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    );
  }

  async resolveGuestRequest(id: Id, action: "accept" | "reject" | "done", opts: { staffId?: Id } = {}): Promise<void> {
    const req = this.state.guestRequests.find((r) => r.id === id);
    if (!req) throw new RepositoryError("not_found", "Petición no encontrada");
    if (req.status !== "pending") throw new RepositoryError("conflict", "Otro compañero ya la ha atendido");
    if (action === "accept") {
      if (req.kind !== "order") throw new RepositoryError("invalid", "Solo se aceptan pedidos");
      this.applyGuestOrder(req, opts.staffId);
    } else if (action === "done" && req.kind === "order") {
      throw new RepositoryError("invalid", "Un pedido se acepta o se rechaza");
    }
    req.status = action === "accept" ? "accepted" : action === "reject" ? "rejected" : "done";
    req.resolvedAt = this.nowIso();
    this.emit("guest_requests");
  }

  /** Pasa el pedido del cliente a la comanda de la mesa ya enviado (primeros ya; segundos esperan a «Marchar»). */
  private applyGuestOrder(req: GuestRequest, staffId?: Id): void {
    // Se vuelve a validar contra la carta de ahora (puede haberse agotado algo desde que pidió).
    const check = validateGuestCart(
      req.items.map((i) => ({ menuItemId: i.menuItemId, qty: i.qty, note: i.note, modifiers: i.modifiers.map((m) => ({ groupId: m.groupId, optionId: m.optionId })) })),
      this.state.menu,
    );
    if (!check.ok) throw new RepositoryError("conflict", check.error);
    const ticket = this.openTicketFor(req.tableId, staffId);
    const at = this.nowIso();
    const autoReady = !this.state.restaurant.hasKitchenDisplay;
    for (const it of check.items) {
      const item = this.state.menu.find((m) => m.id === it.menuItemId)!;
      const fires = autoReady || firesOnSend(item.course);
      ticket.lines.push(
        makeLine({
          id: this.newId("ln"), menuItemId: item.id, name: item.name, priceCents: it.unitPriceCents, qty: it.qty, station: item.station,
          note: it.note, status: autoReady ? "ready" : "sent", sentAt: at, firedAt: fires ? at : null, readyAt: autoReady ? at : null,
          allergens: [...item.allergens], modifiers: it.modifiers, course: item.course,
        }),
      );
    }
    ticket.lastSentAt = at;
    this.emit("tickets");
  }

  // Lado del cliente (GuestMenuService): solo con el token del QR de la mesa.

  private guestTable(token: string) {
    const link = this.state.tableMenuLinks.find((l) => l.token === token);
    const table = link && this.state.elements.find((e) => e.id === link.tableId && isServiceable(e.shape));
    if (!table) throw new RepositoryError("not_found", "Este QR ya no es válido. Pide la carta al camarero.");
    if (this.state.restaurant.guestOrdering === "off") throw new RepositoryError("forbidden", "La carta digital no está disponible en este local.");
    return table;
  }

  async loadGuestMenu(token: string): Promise<GuestMenu> {
    const table = this.guestTable(token);
    return {
      restaurantName: this.state.restaurant.name,
      tableLabel: table.label,
      mode: this.state.restaurant.guestOrdering,
      items: clone(sortMenu(this.state.menu.filter((m) => m.active))),
    };
  }

  private readonly guestOps = new Map<string, GuestOrderResult>();

  async submitGuestOrder(token: string, input: { items: GuestCartItem[]; note: string | null; clientOpId: string }): Promise<GuestOrderResult> {
    const table = this.guestTable(token);
    const opKey = `${table.id}:${input.clientOpId}`;
    const prev = this.guestOps.get(opKey);
    if (prev) return prev;
    const mode = this.state.restaurant.guestOrdering;
    if (mode !== "confirm" && mode !== "direct") throw new RepositoryError("forbidden", "En este local se pide al camarero.");
    const check = validateGuestCart(input.items, this.state.menu, input.note);
    if (!check.ok) throw new RepositoryError("invalid", check.error);
    const recent = this.state.guestRequests.filter((r) => r.tableId === table.id);
    const rate = guestRateCheck(recent, "order", this.now());
    if (!rate.ok) throw new RepositoryError("conflict", rate.error);
    const req: GuestRequest = {
      id: this.newId("gr"), tableId: table.id, kind: "order", items: check.items, note: input.note?.trim() || null,
      status: "pending", createdAt: this.nowIso(), resolvedAt: null,
    };
    this.state.guestRequests.push(req);
    // Directo solo si un camarero ya abrió la mesa (si no, lo confirma sala).
    if (mode === "direct" && this.findOpenTicket(table.id)) {
      this.applyGuestOrder(req);
      req.status = "accepted";
      req.resolvedAt = this.nowIso();
    }
    this.emit("guest_requests");
    const result: GuestOrderResult = { requestId: req.id, status: req.status === "accepted" ? "accepted" : "pending" };
    this.guestOps.set(opKey, result);
    return result;
  }

  async callStaff(token: string, kind: "waiter" | "bill"): Promise<void> {
    const table = this.guestTable(token);
    const recent = this.state.guestRequests.filter((r) => r.tableId === table.id);
    if (recent.some((r) => r.kind === kind && r.status === "pending")) return;
    const rate = guestRateCheck(recent, kind, this.now());
    if (!rate.ok) throw new RepositoryError("conflict", rate.error);
    this.state.guestRequests.push({
      id: this.newId("gr"), tableId: table.id, kind, items: [], note: null, status: "pending", createdAt: this.nowIso(), resolvedAt: null,
    });
    if (kind === "bill" && table.status === "occupied") {
      table.status = "bill_requested";
      this.emit("floor");
    }
    this.emit("guest_requests");
  }

  async guestRequestStatus(token: string, ids: Id[]): Promise<{ id: Id; status: GuestRequestStatus }[]> {
    const table = this.guestTable(token);
    return this.state.guestRequests.filter((r) => r.tableId === table.id && ids.includes(r.id)).map((r) => ({ id: r.id, status: r.status }));
  }

  private linkUrl(token: string): string {
    return `${this.linkBaseUrl}/vincular?token=${encodeURIComponent(token)}`;
  }

  private newToken(role: DeviceRole): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const code = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
    return `TF-${role === "kitchen" ? "C" : role === "manager" ? "G" : "S"}-${code}`;
  }

  private publicLink({ token: _token, ...link }: DemoState["deviceLinks"][number]): DeviceLink {
    return clone(link);
  }

  /** Revoca los dispositivos activos vinculados con alguno de esos enlaces. */
  private revokeDevicesOf(linkIds: Id[]): Id[] {
    const at = this.nowIso();
    const revoked: Id[] = [];
    this.state.devices.forEach((d) => {
      if (!d.revokedAt && d.linkId && linkIds.includes(d.linkId)) {
        d.revokedAt = at;
        revoked.push(d.id);
      }
    });
    return revoked;
  }

  async listDevices(): Promise<BoundDevice[]> {
    return clone(this.state.devices);
  }

  async revokeDevice(deviceId: Id): Promise<void> {
    const dev = this.state.devices.find((d) => d.id === deviceId);
    if (!dev) throw new RepositoryError("not_found", "Dispositivo no encontrado");
    dev.revokedAt ??= this.nowIso();
    this.emit("devices");
  }

  async listDeviceLinks(opts: { includeInactive?: boolean } = {}): Promise<DeviceLink[]> {
    const now = this.now();
    return this.state.deviceLinks
      .filter((l) => opts.includeInactive || linkStatus(l, now) === "active")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((l) => this.publicLink(l));
  }

  async getPrintedLink(role: DeviceRole): Promise<CreatedDeviceLink | null> {
    const link = this.state.deviceLinks.find((l) => l.kind === "printed" && l.role === role && !l.revokedAt);
    return link ? { link: this.publicLink(link), token: link.token, url: this.linkUrl(link.token) } : null;
  }

  async rotatePrintedLink(role: DeviceRole, opts: { revokeDevices: boolean }): Promise<LinkRotation> {
    const at = this.nowIso();
    const previous = this.state.deviceLinks.filter((l) => l.kind === "printed" && l.role === role);
    const revokedLinkIds = previous.filter((l) => !l.revokedAt).map((l) => l.id);
    previous.forEach((l) => (l.revokedAt ??= at));
    const revokedDeviceIds = opts.revokeDevices ? this.revokeDevicesOf(previous.map((l) => l.id)) : [];

    const token = this.newToken(role);
    const link = {
      id: this.newId("qr"),
      label: PRINTED_LABEL[role],
      role,
      kind: "printed" as const,
      token,
      expiresAt: null,
      revokedAt: null,
      usedAt: null,
      createdAt: at,
    };
    this.state.deviceLinks.push(link);
    this.emit("devices");
    return { created: { link: this.publicLink(link), token, url: this.linkUrl(token) }, revokedLinkIds, revokedDeviceIds };
  }

  async createTemporaryLink(input: { role: TemporaryLinkRole; label: string; ttlMinutes: number }): Promise<CreatedDeviceLink> {
    if ((input.role as DeviceRole) === "manager") {
      throw new RepositoryError("invalid", "Para gerentes usa el QR de gerente: siempre pide segunda confirmación");
    }
    const label = input.label.trim();
    if (!label) throw new RepositoryError("invalid", "Pon un nombre al enlace (p. ej. «Móvil de Lucía»)");
    if (!(input.ttlMinutes >= 1 && input.ttlMinutes <= 7 * 24 * 60)) {
      throw new RepositoryError("invalid", "Un enlace temporal dura entre 1 minuto y 7 días");
    }
    const token = this.newToken(input.role);
    const link = {
      id: this.newId("lnk"),
      label,
      role: input.role,
      kind: "temporary" as const,
      token,
      expiresAt: new Date(this.now() + input.ttlMinutes * 60_000).toISOString(),
      revokedAt: null,
      usedAt: null,
      createdAt: this.nowIso(),
    };
    this.state.deviceLinks.push(link);
    this.emit("devices");
    return { link: this.publicLink(link), token, url: this.linkUrl(token) };
  }

  async revokeDeviceLink(linkId: Id, opts: { revokeDevices?: boolean } = {}): Promise<LinkRevocation> {
    const link = this.state.deviceLinks.find((l) => l.id === linkId);
    if (!link) throw new RepositoryError("not_found", "Enlace no encontrado");
    link.revokedAt ??= this.nowIso();
    const revokedDeviceIds = opts.revokeDevices ? this.revokeDevicesOf([link.id]) : [];
    this.emit("devices");
    return { revokedDeviceIds };
  }

  async redeemDeviceLink(token: string, deviceLabel: string): Promise<RedeemResult> {
    const link = this.state.deviceLinks.find((l) => l.token === token.trim());
    const status = link ? linkStatus(link, this.now()) : null;
    if (!link || status === "revoked") {
      throw new RepositoryError("forbidden", "Este QR ya no es válido. Pide al gerente el QR nuevo.");
    }
    if (status === "expired") throw new RepositoryError("forbidden", "Este enlace ha caducado. Pide al gerente uno nuevo.");
    const label = deviceLabel.trim() || DEFAULT_DEVICE_LABEL[link.role];
    link.usedAt = this.nowIso();
    if (link.role === "manager") return { status: "pending_approval", request: this.createManagerRequest(link.id, label) };
    const device = this.bindDevice(link.id, label, link.role);
    this.emit("devices");
    return { status: "bound", device };
  }

  async confirmManagerBinding(requestId: Id, code: string): Promise<BoundDevice> {
    const req = this.findManagerRequest(requestId);
    this.assertRequestPending(req);
    if (code.trim() !== req.code) {
      req.attempts += 1;
      if (req.attempts >= MANAGER_BIND_MAX_CODE_ATTEMPTS) {
        req.status = "rejected";
        this.emit("devices");
        throw new RepositoryError("forbidden", "Demasiados intentos. Vuelve a escanear el QR de gerente.");
      }
      const left = MANAGER_BIND_MAX_CODE_ATTEMPTS - req.attempts;
      throw new RepositoryError("invalid", `Código incorrecto. Te quedan ${left} ${left === 1 ? "intento" : "intentos"}.`);
    }
    const device = this.approveRequest(req);
    this.emit("devices");
    return device;
  }

  async getManagerBindRequest(requestId: Id): Promise<{ request: ManagerBindRequest; device: BoundDevice | null }> {
    const req = this.findManagerRequest(requestId);
    this.expireIfNeeded(req);
    const device = req.deviceId ? this.state.devices.find((d) => d.id === req.deviceId) ?? null : null;
    return { request: this.publicRequest(req), device: device ? clone(device) : null };
  }

  async listManagerBindRequests(): Promise<ManagerBindRequest[]> {
    this.state.managerRequests.forEach((r) => this.expireIfNeeded(r));
    return this.state.managerRequests
      .filter((r) => r.status === "pending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => this.publicRequest(r));
  }

  async decideManagerBindRequest(requestId: Id, approve: boolean): Promise<void> {
    const req = this.findManagerRequest(requestId);
    this.assertRequestPending(req);
    if (approve) this.approveRequest(req);
    else req.status = "rejected";
    this.emit("devices");
  }

  /** Solo demo: correos que habría recibido el dueño (códigos de vinculación de gerente). */
  demoOutbox(): DemoEmail[] {
    return clone(this.state.outbox);
  }

  private bindDevice(linkId: Id, label: string, role: DeviceRole): BoundDevice {
    const device: BoundDevice = {
      id: this.newId("dev"),
      label,
      role,
      linkId,
      lastSeenAt: this.nowIso(),
      batteryPct: null,
      charging: null,
      revokedAt: null,
    };
    this.state.devices.push(device);
    return clone(device);
  }

  private createManagerRequest(linkId: Id, label: string): ManagerBindRequest {
    const pendingForLink = this.state.managerRequests.filter((r) => r.linkId === linkId && (this.expireIfNeeded(r), r.status === "pending"));
    if (pendingForLink.length >= 3) {
      throw new RepositoryError("conflict", "Ya hay varias solicitudes de gerente pendientes. Espera unos minutos o pide que las revisen.");
    }
    const digits = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
    const code = digits.toString().padStart(6, "0");
    const createdAt = this.nowIso();
    const req = {
      id: this.newId("mgr"),
      label,
      status: "pending" as const,
      sentTo: maskEmail(this.state.ownerEmail),
      createdAt,
      expiresAt: new Date(this.now() + MANAGER_BIND_TTL_MINUTES * 60_000).toISOString(),
      deviceId: null,
      linkId,
      code,
      attempts: 0,
    };
    this.state.managerRequests.push(req);
    this.state.outbox.push({
      to: this.state.ownerEmail,
      subject: `Código para dar acceso de gerente a «${label}»`,
      body: `Alguien ha escaneado el QR de gerente de ${this.state.restaurant.name} desde «${label}». Si eres tú o lo autorizas, introduce este código en ese dispositivo. Caduca en ${MANAGER_BIND_TTL_MINUTES} minutos. Si no lo reconoces, ignóralo y renueva el QR de gerente.`,
      code,
      sentAt: createdAt,
    });
    this.emit("devices");
    return this.publicRequest(req);
  }

  private findManagerRequest(requestId: Id) {
    const req = this.state.managerRequests.find((r) => r.id === requestId);
    if (!req) throw new RepositoryError("not_found", "Solicitud no encontrada. Vuelve a escanear el QR de gerente.");
    return req;
  }

  private expireIfNeeded(req: DemoState["managerRequests"][number]): void {
    if (req.status === "pending" && Date.parse(req.expiresAt) <= this.now()) req.status = "expired";
  }

  private assertRequestPending(req: DemoState["managerRequests"][number]): void {
    this.expireIfNeeded(req);
    if (req.status === "expired") throw new RepositoryError("forbidden", "La solicitud ha caducado. Vuelve a escanear el QR de gerente.");
    if (req.status !== "pending") throw new RepositoryError("conflict", "Esta solicitud ya está resuelta.");
    const link = this.state.deviceLinks.find((l) => l.id === req.linkId);
    if (!link || linkStatus(link, this.now()) !== "active") {
      req.status = "rejected";
      throw new RepositoryError("forbidden", "Este QR ya no es válido. Pide al gerente el QR nuevo.");
    }
  }

  private approveRequest(req: DemoState["managerRequests"][number]): BoundDevice {
    const device = this.bindDevice(req.linkId, req.label, "manager");
    req.status = "approved";
    req.deviceId = device.id;
    return device;
  }

  private publicRequest({ linkId: _l, code: _c, attempts: _a, ...req }: DemoState["managerRequests"][number]): ManagerBindRequest {
    return clone(req);
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
