import { computeSettlement, linesSubtotal, summarizePayments } from "../../domain/checkout";
import type {
  CashSummary,
  ClockAction,
  FloorElement,
  Course,
  Id,
  IsoDateTime,
  MenuItem,
  Payment,
  Restaurant,
  Shift,
  TableGroup,
  TableStatus,
  Ticket,
  TicketLine,
  TimeEntry,
} from "../../domain/types";
import {
  RepositoryError,
  type AddLineOptions,
  type ChangeListener,
  type ChangedEntity,
  type CheckoutInput,
  type LineAdjustment,
  type Repository,
} from "../Repository";
import { MAX_GUESTS, resolveModifiers, sameModifiers, type ModifierPick } from "../../domain/menu";
import { firesOnSend, isHeld, makeLine, makeTicket, planCheckout } from "../../domain/order";

/**
 * Cola offline para el servicio en sala (terrazas con WiFi irregular).
 *
 * Envuelve cualquier `Repository`:
 * - Guarda la última respuesta de cada lectura; sin red, la sirve desde ahí.
 * - Las operaciones del servicio (añadir/quitar productos, enviar a barra/cocina, Lista/Reabrir,
 *   estado de mesa, cobro y fichaje) se aplican al momento sobre esos datos y, si no hay red,
 *   se guardan en una cola persistente que se reintenta sola, en orden, al volver la conexión.
 * - El cobro lleva un `clientOpId`: si un reintento llega dos veces, el servidor no cobra dos veces.
 * - El fichaje guarda su hora real (`at`), no la de la sincronización.
 * - El resto (editar plano, carta, equipo, cerrar caja, QR…) necesita conexión.
 *
 * Si una operación de la cola falla por otro motivo (p. ej. otro dispositivo cobró la mesa), se
 * descarta y queda en `failures` para avisar en pantalla.
 */

/** Fichajes guardados para responder sin red (los últimos 40 días que se hayan consultado). */
const TIME_POOL_KEY = "timeEntryPool";
const TIME_POOL_DAYS = 40;

export interface OfflineStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** localStorage (persiste entre recargas). Si no está disponible, memoria. */
export function browserStorage(): OfflineStorage {
  try {
    const ls = window.localStorage;
    const probe = "tf.offline.probe";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
    return {
      get: (k) => ls.getItem(k),
      set: (k, v) => {
        try {
          ls.setItem(k, v);
        } catch {
          /* almacenamiento lleno: la cola sigue en memoria */
        }
      },
    };
  } catch {
    return memoryStorage();
  }
}

export function memoryStorage(): OfflineStorage {
  const data = new Map<string, string>();
  return { get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
}

type OpBase = { id: string; createdAt: IsoDateTime; label: string };
export type QueuedOp = OpBase &
  (
    | {
        kind: "addLine"; tableId: Id; menuItemId: Id; note: string | null; staffId?: Id; qty: number; localLineId: Id | null;
        modifiers?: ModifierPick[]; course?: Course | null;
      }
    | { kind: "setLineCourse"; lineId: Id; course: Course | null }
    | { kind: "fireCourse"; tableId: Id; course: Course }
    | { kind: "markLineServed"; lineId: Id }
    | { kind: "setGuests"; tableId: Id; guests: number | null }
    | { kind: "setDraftLineQty"; lineId: Id; qty: number }
    | { kind: "sendDraftLines"; tableId: Id }
    | { kind: "markLineReady"; lineId: Id }
    | { kind: "reopenLine"; lineId: Id }
    | { kind: "setTableStatus"; tableId: Id; status: TableStatus }
    | { kind: "checkoutTable"; input: CheckoutInput & { clientOpId: string } }
    | { kind: "clock"; staffId: Id; action: ClockAction; at: IsoDateTime }
  );
type NewOp = QueuedOp extends infer O ? (O extends QueuedOp ? Omit<O, "id" | "createdAt"> : never) : never;

export interface SyncFailure {
  id: string;
  label: string;
  message: string;
  at: IsoDateTime;
}

export interface OfflineStatus {
  /** Hay red (según el navegador y el último intento). */
  online: boolean;
  /** Cambios guardados en el dispositivo pendientes de enviar. */
  pending: number;
  syncing: boolean;
  /** Cambios de la cola que el servidor rechazó al sincronizar. */
  failures: SyncFailure[];
  /** Solo demo: «Probar sin conexión». */
  simulated: boolean;
}

export interface OfflineOptions {
  storage?: OfflineStorage;
  /** Reintento periódico mientras quedan cambios pendientes. */
  retryMs?: number;
  now?: () => number;
}

interface Persisted {
  queue: QueuedOp[];
  idMap: Record<string, Id>;
  cache: Record<string, unknown>;
  failures: SyncFailure[];
}

const LOCAL = "local:";
const isLocal = (id: Id) => id.startsWith(LOCAL);
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export function isNetworkError(err: unknown): boolean {
  return (err instanceof RepositoryError && err.code === "network") || err instanceof TypeError;
}

/** Tras un fallo de red, durante este tiempo no se espera a la red: se encola directamente. */
const BACKOFF_MS = 10_000;

export class OfflineRepository implements Repository {
  private scope: Id | null = null;
  private queue: QueuedOp[] = [];
  private idMap: Record<string, Id> = {};
  private cache = new Map<string, unknown>();
  private failures: SyncFailure[] = [];
  private simulated = false;
  private lastNetworkFailure = 0;
  private flushing: Promise<void> | null = null;
  private readonly listeners = new Set<ChangeListener>();
  private readonly statusListeners = new Set<(s: OfflineStatus) => void>();
  private readonly storage: OfflineStorage;
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly inner: Repository,
    opts: OfflineOptions = {},
  ) {
    this.storage = opts.storage ?? memoryStorage();
    this.now = opts.now ?? Date.now;
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => void this.flush());
      window.addEventListener("offline", () => this.emitStatus());
      this.timer = setInterval(() => {
        if (this.queue.length > 0) void this.flush();
      }, opts.retryMs ?? 15_000);
    }
  }

  get kind() {
    return this.inner.kind;
  }
  get restaurantId() {
    return this.inner.restaurantId;
  }

  // ─── Estado de la cola ───────────────────────────────────────────────────────

  getOfflineStatus(): OfflineStatus {
    this.ensureScope();
    return {
      online: this.canTryNetwork(),
      pending: this.queue.length,
      syncing: this.flushing !== null,
      failures: [...this.failures],
      simulated: this.simulated,
    };
  }

  onOfflineStatus(listener: (s: OfflineStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  clearSyncFailures(): void {
    this.failures = [];
    this.persist();
    this.emitStatus();
  }

  /** Solo para la demo: simula que se cae (o vuelve) la conexión. */
  setSimulatedOffline(offline: boolean): void {
    this.simulated = offline;
    this.lastNetworkFailure = 0;
    this.emitStatus();
    if (!offline) void this.flush();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private emitStatus() {
    const s = this.getOfflineStatus();
    this.statusListeners.forEach((l) => l(s));
  }

  private emit(...entities: ChangedEntity[]) {
    for (const e of entities) this.listeners.forEach((l) => l(e));
  }

  private browserOnline(): boolean {
    return typeof navigator === "undefined" || navigator.onLine !== false;
  }

  private canTryNetwork(): boolean {
    return !this.simulated && this.browserOnline() && this.now() - this.lastNetworkFailure > BACKOFF_MS;
  }

  private storageKey(id: Id) {
    return `tf.offline.v1.${id}`;
  }

  /** Cada local tiene su cola y sus datos guardados (la demo puede cambiar de local). */
  private ensureScope() {
    const id = this.inner.restaurantId;
    if (this.scope === id) return;
    this.scope = id;
    const raw = this.storage.get(this.storageKey(id));
    const data: Persisted = raw ? (JSON.parse(raw) as Persisted) : { queue: [], idMap: {}, cache: {}, failures: [] };
    this.queue = data.queue;
    this.idMap = data.idMap;
    this.cache = new Map(Object.entries(data.cache));
    this.failures = data.failures;
  }

  private persist() {
    if (!this.scope) return;
    const data: Persisted = { queue: this.queue, idMap: this.idMap, cache: Object.fromEntries(this.cache), failures: this.failures };
    this.storage.set(this.storageKey(this.scope), JSON.stringify(data));
  }

  private nowIso() {
    return new Date(this.now()).toISOString();
  }

  private newId() {
    return `${LOCAL}${crypto.randomUUID()}`;
  }

  // ─── Lecturas con respaldo ───────────────────────────────────────────────────

  private key(method: string, args: unknown[]) {
    while (args.length > 0 && args[args.length - 1] === undefined) args.pop();
    return `${method}${JSON.stringify(args)}`;
  }

  private async read<T>(method: string, args: unknown[], load: () => Promise<T>): Promise<T> {
    this.ensureScope();
    const key = this.key(method, args);
    if (this.queue.length > 0 && this.canTryNetwork()) await this.flush();
    if (this.queue.length === 0 && this.canTryNetwork()) {
      try {
        const value = await load();
        this.lastNetworkFailure = 0;
        this.cache.set(key, clone(value));
        this.persist();
        return value;
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        this.networkFailed();
      }
    }
    if (this.cache.has(key)) return clone(this.cache.get(key) as T);
    throw new RepositoryError("network", "Sin conexión y sin datos guardados en este dispositivo");
  }

  private networkFailed() {
    const wasOnline = this.canTryNetwork();
    this.lastNetworkFailure = this.now();
    if (wasOnline) this.emitStatus();
  }

  private cached<T>(method: string, args: unknown[] = []): T | undefined {
    return this.cache.get(this.key(method, args)) as T | undefined;
  }

  /** Actualiza todas las copias guardadas de una lectura (p. ej. el plano de cada zona). */
  private updateAll<T>(method: string, update: (value: T) => T) {
    for (const [k, v] of this.cache) {
      if (k.startsWith(`${method}[`)) this.cache.set(k, update(v as T));
    }
  }

  getRestaurant() {
    return this.read("getRestaurant", [], () => this.inner.getRestaurant());
  }
  setZoneBackground: Repository["setZoneBackground"] = (zoneId, input) => this.inner.setZoneBackground(zoneId, input);
  listZones() {
    return this.read("listZones", [], () => this.inner.listZones());
  }
  listFloorElements(zoneId?: Id) {
    return this.read("listFloorElements", [zoneId], () => this.inner.listFloorElements(zoneId));
  }
  listTableGroups() {
    return this.read("listTableGroups", [], () => this.inner.listTableGroups());
  }
  listMenuItems(opts?: { includeUnavailable?: boolean }) {
    return this.read("listMenuItems", [opts?.includeUnavailable ? opts : undefined], () => this.inner.listMenuItems(opts));
  }
  listOpenTickets() {
    return this.read("listOpenTickets", [], () => this.inner.listOpenTickets());
  }
  async getOpenTicket(tableId: Id) {
    try {
      return await this.read("getOpenTicket", [tableId], () => this.inner.getOpenTicket(tableId));
    } catch (err) {
      // Sin copia de esa mesa pero con la lista de comandas guardada.
      const fromList = this.findTicket(tableId);
      if (isNetworkError(err) && fromList !== undefined) return clone(fromList);
      throw err;
    }
  }
  getCurrentShift() {
    return this.read("getCurrentShift", [], () => this.inner.getCurrentShift());
  }
  listClosedOrders(range: { from: IsoDateTime; to: IsoDateTime }) {
    return this.read("listClosedOrders", [range], () => this.inner.listClosedOrders(range));
  }
  listShiftPayments(shiftId?: Id) {
    return this.read("listShiftPayments", [shiftId], () => this.inner.listShiftPayments(shiftId));
  }
  getCashSummary(shiftId?: Id) {
    return this.read("getCashSummary", [shiftId], () => this.inner.getCashSummary(shiftId));
  }
  listStaff() {
    return this.read("listStaff", [], () => this.inner.listStaff());
  }
  /**
   * Los fichajes se piden con rangos que cambian a cada minuto, así que no se guardan por consulta
   * sino en un único almacén de fichajes conocidos: sin red se responde filtrando ese almacén.
   */
  async listTimeEntries(range: { from: IsoDateTime; to: IsoDateTime; staffId?: Id }): Promise<TimeEntry[]> {
    this.ensureScope();
    if (this.queue.length > 0 && this.canTryNetwork()) await this.flush();
    if (this.queue.length === 0 && this.canTryNetwork()) {
      try {
        const value = await this.inner.listTimeEntries(range);
        this.lastNetworkFailure = 0;
        const inRange = (e: TimeEntry) => e.at >= range.from && e.at <= range.to && (!range.staffId || e.staffId === range.staffId);
        const keepFrom = new Date(this.now() - TIME_POOL_DAYS * 86_400_000).toISOString();
        this.cache.set(TIME_POOL_KEY, [...this.timePool().filter((e) => !inRange(e) && e.at >= keepFrom), ...clone(value)]);
        this.persist();
        return value;
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        this.networkFailed();
      }
    }
    return this.timePool()
      .filter((e) => e.at >= range.from && e.at <= range.to && (!range.staffId || e.staffId === range.staffId))
      .sort((a, b) => a.at.localeCompare(b.at));
  }

  private timePool(): TimeEntry[] {
    return clone((this.cache.get(TIME_POOL_KEY) as TimeEntry[] | undefined) ?? []);
  }

  // ─── Operaciones del servicio (se encolan sin red) ───────────────────────────

  /**
   * Intenta la operación en el servidor; si no hay red, la aplica sobre los datos guardados
   * (`optimistic`, que valida y puede lanzar) y la encola.
   */
  private async mutate<T>(online: () => Promise<T>, optimistic: () => { result: T; op: NewOp | null; changed: ChangedEntity[] }): Promise<T> {
    this.ensureScope();
    if (this.queue.length > 0 && this.canTryNetwork()) await this.flush();
    if (this.queue.length === 0 && this.canTryNetwork()) {
      try {
        const result = await online();
        this.lastNetworkFailure = 0;
        return result;
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        this.networkFailed();
      }
    }
    const { result, op, changed } = optimistic();
    if (op) this.queue.push({ ...op, id: crypto.randomUUID(), createdAt: this.nowIso() } as QueuedOp);
    this.persist();
    this.emit(...changed);
    this.emitStatus();
    return clone(result);
  }

  private findTicket(tableId: Id): Ticket | null | undefined {
    const direct = this.cached<Ticket | null>("getOpenTicket", [tableId]);
    if (direct !== undefined) return direct;
    const list = this.cached<Ticket[]>("listOpenTickets");
    return list ? (list.find((t) => t.tableId === tableId) ?? null) : undefined;
  }

  private findTicketByLine(lineId: Id): Ticket | undefined {
    const tickets = [
      ...(this.cached<Ticket[]>("listOpenTickets") ?? []),
      ...[...this.cache.entries()].filter(([k]) => k.startsWith("getOpenTicket[")).map(([, v]) => v as Ticket | null),
    ];
    return tickets.find((t) => t?.lines.some((l) => l.id === lineId)) ?? undefined;
  }

  private putTicket(tableId: Id, ticket: Ticket | null) {
    this.cache.set(this.key("getOpenTicket", [tableId]), clone(ticket));
    const list = this.cached<Ticket[]>("listOpenTickets");
    if (list) {
      const rest = list.filter((t) => t.tableId !== tableId);
      this.cache.set(this.key("listOpenTickets", []), ticket ? [...rest, clone(ticket)] : rest);
    }
  }

  private setFloorStatus(tableId: Id, status: TableStatus, onlyFrom?: TableStatus[]) {
    this.updateAll<FloorElement[]>("listFloorElements", (els) =>
      els.map((e) => (e.id === tableId && (!onlyFrom || onlyFrom.includes(e.status)) ? { ...e, status } : e)),
    );
  }

  private tableLabel(tableId: Id): string {
    for (const [k, v] of this.cache) {
      if (!k.startsWith("listFloorElements[")) continue;
      const el = (v as FloorElement[]).find((e) => e.id === tableId);
      if (el) return el.label;
    }
    return "Mesa";
  }

  private findMenuItem(menuItemId: Id): MenuItem | undefined {
    for (const [k, v] of this.cache) {
      if (!k.startsWith("listMenuItems[")) continue;
      const item = (v as MenuItem[]).find((m) => m.id === menuItemId);
      if (item) return item;
    }
    return undefined;
  }

  private addQueuedQty(localLineId: Id, delta: number): boolean {
    const op = this.queue.find((o) => o.kind === "addLine" && o.localLineId === localLineId);
    if (!op || op.kind !== "addLine") return false;
    op.qty += delta;
    if (op.qty <= 0) this.queue = this.queue.filter((o) => o !== op);
    return true;
  }

  addLine(tableId: Id, menuItemId: Id, opts: AddLineOptions = {}): Promise<Ticket> {
    return this.mutate(
      () => this.inner.addLine(tableId, menuItemId, opts),
      () => {
        const item = this.findMenuItem(menuItemId);
        if (!item || !item.active) throw new RepositoryError("network", "Sin conexión: este producto no está guardado en el dispositivo");
        const resolved = resolveModifiers(item, opts.modifiers ?? []);
        if (!resolved.ok) throw new RepositoryError("invalid", resolved.error);
        const course = opts.course === undefined ? item.course : opts.course;
        const note = opts.note?.trim() || null;
        const ticket: Ticket =
          clone(this.findTicket(tableId)) ?? makeTicket({ id: this.newId(), tableId, waiterStaffId: opts.staffId ?? null, openedAt: this.nowIso() });
        const existing = ticket.lines.find(
          (l) => l.status === "draft" && l.menuItemId === item.id && l.note === note && l.course === course && sameModifiers(l.modifiers, resolved.modifiers),
        );
        let op: NewOp | null = null;
        const label = `${item.name} en ${this.tableLabel(tableId)}`;
        const base = { kind: "addLine" as const, label, tableId, menuItemId, note, staffId: opts.staffId, qty: 1, modifiers: opts.modifiers, course: opts.course };
        if (existing) {
          existing.qty += 1;
          if (!(isLocal(existing.id) && this.addQueuedQty(existing.id, 1))) op = { ...base, localLineId: null };
        } else {
          const line = makeLine({
            id: this.newId(), menuItemId: item.id, name: item.name, priceCents: resolved.unitPriceCents, qty: 1, station: item.station,
            note, status: "draft", allergens: [...item.allergens], modifiers: resolved.modifiers, course,
          });
          ticket.lines.push(line);
          op = { ...base, localLineId: line.id };
        }
        this.putTicket(tableId, ticket);
        this.setFloorStatus(tableId, "occupied", ["free", "cleaning"]);
        return { result: ticket, op, changed: ["tickets", "floor"] };
      },
    );
  }

  /** Cambia una línea de la comanda guardada (para las operaciones de servicio sin conexión). */
  private patchLine(lineId: Id, fn: (l: TicketLine) => TicketLine | null): Ticket {
    const ticket = clone(this.findTicketByLine(lineId));
    const line = ticket?.lines.find((l) => l.id === lineId);
    if (!ticket || !line) throw new RepositoryError("not_found", "Línea no encontrada");
    const next = fn(line);
    if (next) ticket.lines = ticket.lines.map((l) => (l.id === lineId ? next : l));
    this.putTicket(ticket.tableId, ticket);
    return ticket;
  }

  setLineCourse(lineId: Id, course: Course | null): Promise<Ticket> {
    return this.mutate(
      () => this.inner.setLineCourse(this.idMap[lineId] ?? lineId, course),
      () => {
        const ticket = this.patchLine(lineId, (l) => {
          if (l.status !== "draft") throw new RepositoryError("conflict", "La línea ya se envió a barra/cocina");
          return { ...l, course };
        });
        return { result: ticket, op: { kind: "setLineCourse", label: "Cambiar tiempo", lineId, course }, changed: ["tickets"] };
      },
    );
  }

  fireCourse(tableId: Id, course: Course): Promise<Ticket> {
    return this.mutate(
      () => this.inner.fireCourse(tableId, course),
      () => {
        const ticket = clone(this.findTicket(tableId));
        if (!ticket || !ticket.lines.some((l) => isHeld(l) && l.course === course)) {
          throw new RepositoryError("invalid", "No hay nada esperando de ese tiempo");
        }
        const at = this.nowIso();
        ticket.lines = ticket.lines.map((l) => (isHeld(l) && l.course === course ? { ...l, firedAt: at } : l));
        this.putTicket(tableId, ticket);
        return { result: ticket, op: { kind: "fireCourse", label: `Marchar en ${this.tableLabel(tableId)}`, tableId, course }, changed: ["tickets"] };
      },
    );
  }

  markLineServed(lineId: Id): Promise<void> {
    return this.mutate(
      () => this.inner.markLineServed(this.idMap[lineId] ?? lineId),
      () => {
        this.patchLine(lineId, (l) => ({ ...l, servedAt: this.nowIso() }));
        return { result: undefined, op: { kind: "markLineServed", label: "Servido", lineId }, changed: ["tickets"] };
      },
    );
  }

  setGuests(tableId: Id, guests: number | null): Promise<Ticket> {
    return this.mutate(
      () => this.inner.setGuests(tableId, guests),
      () => {
        if (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS)) {
          throw new RepositoryError("invalid", "Número de comensales no válido");
        }
        const ticket: Ticket = clone(this.findTicket(tableId)) ?? makeTicket({ id: this.newId(), tableId, openedAt: this.nowIso() });
        ticket.guests = guests;
        this.putTicket(tableId, ticket);
        this.setFloorStatus(tableId, "occupied", ["free", "cleaning"]);
        return { result: ticket, op: { kind: "setGuests", label: `Comensales de ${this.tableLabel(tableId)}`, tableId, guests }, changed: ["tickets", "floor"] };
      },
    );
  }

  // Invitar, anular y descontar: cosa del gerente, con conexión (queda registrado en el servidor).
  adjustLine: Repository["adjustLine"] = (input: LineAdjustment) =>
    this.inner.adjustLine({ ...input, lineId: this.idMap[input.lineId] ?? input.lineId });
  setDiscount: Repository["setDiscount"] = (input) => this.inner.setDiscount(input);

  setDraftLineQty(lineId: Id, qty: number): Promise<Ticket> {
    return this.mutate(
      () => this.inner.setDraftLineQty(this.idMap[lineId] ?? lineId, qty),
      () => {
        if (!Number.isInteger(qty) || qty < 0) throw new RepositoryError("invalid", "Cantidad no válida");
        const ticket = clone(this.findTicketByLine(lineId));
        const line = ticket?.lines.find((l) => l.id === lineId);
        if (!ticket || !line) throw new RepositoryError("not_found", "Línea no encontrada");
        if (line.status !== "draft") throw new RepositoryError("conflict", "La línea ya se envió a barra/cocina");
        const delta = qty - line.qty;
        ticket.lines = qty === 0 ? ticket.lines.filter((l) => l.id !== lineId) : ticket.lines.map((l) => (l.id === lineId ? { ...l, qty } : l));
        this.putTicket(ticket.tableId, ticket);
        const merged = isLocal(lineId) && this.addQueuedQty(lineId, delta);
        const op: NewOp | null = merged ? null : { kind: "setDraftLineQty", label: `Cantidad de ${line.name}`, lineId, qty };
        return { result: ticket, op, changed: ["tickets"] };
      },
    );
  }

  sendDraftLines(tableId: Id): Promise<Ticket> {
    return this.mutate(
      () => this.inner.sendDraftLines(tableId),
      () => {
        const ticket = clone(this.findTicket(tableId));
        if (!ticket || !ticket.lines.some((l) => l.status === "draft")) throw new RepositoryError("invalid", "No hay nada pendiente de enviar");
        const hasKds = this.cached<Restaurant>("getRestaurant")?.hasKitchenDisplay ?? true;
        const at = this.nowIso();
        ticket.lines = ticket.lines.map((l) =>
          l.status === "draft"
            ? { ...l, status: hasKds ? "sent" : "ready", sentAt: at, firedAt: !hasKds || firesOnSend(l.course) ? at : null, readyAt: hasKds ? null : at }
            : l,
        );
        ticket.lastSentAt = at;
        this.putTicket(tableId, ticket);
        return { result: ticket, op: { kind: "sendDraftLines", label: `Envío a barra/cocina de ${this.tableLabel(tableId)}`, tableId }, changed: ["tickets"] };
      },
    );
  }

  private setLineStatus(lineId: Id, status: "sent" | "ready") {
    const ticket = clone(this.findTicketByLine(lineId));
    if (!ticket) return;
    ticket.lines = ticket.lines.map((l) =>
      l.id === lineId && l.status !== "draft" ? { ...l, status, readyAt: status === "ready" ? this.nowIso() : null } : l,
    );
    this.putTicket(ticket.tableId, ticket);
  }

  markLineReady(lineId: Id): Promise<void> {
    return this.mutate(
      () => this.inner.markLineReady(this.idMap[lineId] ?? lineId),
      () => {
        this.setLineStatus(lineId, "ready");
        return { result: undefined, op: { kind: "markLineReady", label: "Marcar como lista", lineId }, changed: ["tickets"] };
      },
    );
  }

  reopenLine(lineId: Id): Promise<void> {
    return this.mutate(
      () => this.inner.reopenLine(this.idMap[lineId] ?? lineId),
      () => {
        this.setLineStatus(lineId, "sent");
        return { result: undefined, op: { kind: "reopenLine", label: "Reabrir línea", lineId }, changed: ["tickets"] };
      },
    );
  }

  setTableStatus(tableId: Id, status: TableStatus): Promise<void> {
    return this.mutate(
      () => this.inner.setTableStatus(tableId, status),
      () => {
        this.setFloorStatus(tableId, status);
        return { result: undefined, op: { kind: "setTableStatus", label: `Estado de ${this.tableLabel(tableId)}`, tableId, status }, changed: ["floor"] };
      },
    );
  }

  checkoutTable(input: CheckoutInput): Promise<Payment> {
    // El id de operación se fija antes del primer intento: si la respuesta se pierde, el reintento no cobra dos veces.
    const withOp = { ...input, clientOpId: input.clientOpId ?? crypto.randomUUID() };
    return this.mutate(
      () => this.inner.checkoutTable(withOp),
      () => {
        const ticket = this.findTicket(input.tableId);
        if (!ticket || ticket.lines.length === 0) throw new RepositoryError("invalid", "La mesa no tiene nada que cobrar");
        const hasKds = this.cached<Restaurant>("getRestaurant")?.hasKitchenDisplay ?? true;
        if (hasKds && ticket.lines.some((l) => l.status === "draft")) {
          throw new RepositoryError("conflict", "Hay productos sin enviar: envíalos o elimínalos antes de cobrar");
        }
        const tipCents = Math.max(0, Math.round(input.tipCents));
        const plan = planCheckout(ticket, input.part);
        if (!plan.ok) throw new RepositoryError("invalid", plan.error);
        const subtotalCents = plan.amountCents;
        const s = computeSettlement({ method: input.method, subtotalCents, tipCents, cardCents: input.cardCents, cashGivenCents: input.cashGivenCents });
        if (!s.settled && subtotalCents > 0) throw new RepositoryError("invalid", "El cobro no está completo");
        const label = this.tableLabel(input.tableId);
        const payment: Payment = {
          id: this.newId(), shiftId: this.cached<Shift>("getCurrentShift")?.id ?? "", ticketId: ticket.id, tableLabel: label,
          method: input.method, subtotalCents, tipCents, cardCents: s.cardCents, cashCents: s.cashCents, totalCents: s.totalCents,
          staffId: input.staffId ?? ticket.waiterStaffId, paidAt: this.nowIso(),
        };
        if (plan.closes) {
          this.putTicket(input.tableId, null);
          this.setFloorStatus(input.tableId, "cleaning");
          this.updateAll<TableGroup[]>("listTableGroups", (gs) => gs.filter((g) => !g.memberIds.includes(input.tableId)));
        } else {
          const next = clone(ticket);
          next.paidCents += subtotalCents;
          next.lines = next.lines.map((l) => {
            const paid = plan.lines.filter((p) => p.lineId === l.id).reduce((a, p) => a + p.qty, 0);
            return paid ? { ...l, paidQty: l.paidQty + paid } : l;
          });
          this.putTicket(input.tableId, next);
        }
        this.updateAll<Payment[]>("listShiftPayments", (ps) => [payment, ...ps]);
        const added = summarizePayments([payment]);
        this.updateAll<CashSummary>("getCashSummary", (c) => ({
          cashCents: c.cashCents + added.cashCents,
          cardCents: c.cardCents + added.cardCents,
          tipsCents: c.tipsCents + added.tipsCents,
          closedTables: c.closedTables + (plan.closes ? 1 : 0),
        }));
        return {
          result: payment,
          op: { kind: "checkoutTable", label: `Cobro de ${label}`, input: withOp },
          changed: ["payments", "tickets", "groups", "floor"],
        };
      },
    );
  }

  clock(staffId: Id, action: ClockAction, opts: { at?: IsoDateTime } = {}): Promise<TimeEntry> {
    const at = opts.at ?? this.nowIso();
    return this.mutate(
      () => this.inner.clock(staffId, action, opts),
      () => {
        const entry: TimeEntry = { id: this.newId(), staffId, action, at, correctionReason: null };
        this.cache.set(TIME_POOL_KEY, [...this.timePool(), entry]);
        return { result: entry, op: { kind: "clock", label: "Fichaje", staffId, action, at }, changed: ["time_entries"] };
      },
    );
  }

  // ─── Sincronización ──────────────────────────────────────────────────────────

  /** Envía la cola en orden. Se para en el primer fallo de red; descarta (y avisa) lo que el servidor rechaza. */
  flush(): Promise<void> {
    this.ensureScope();
    if (this.flushing) return this.flushing;
    if (this.queue.length === 0 || this.simulated || !this.browserOnline()) return Promise.resolve();
    this.flushing = (async () => {
      // Primero se suelta el hilo: así `this.flushing` ya está asignado cuando el servidor avisa
      // de un cambio (el demo avisa de forma síncrona) y una pantalla relee, y no se reenvía nada dos veces.
      await Promise.resolve();
      this.emitStatus();
      let sent = 0;
      while (this.queue.length > 0) {
        const op = this.queue[0];
        try {
          await this.apply(op);
          this.lastNetworkFailure = 0;
          sent += 1;
        } catch (err) {
          if (isNetworkError(err)) {
            this.lastNetworkFailure = this.now();
            break;
          }
          this.failures.push({
            id: op.id, label: op.label, at: this.nowIso(),
            message: err instanceof Error ? err.message : String(err),
          });
        }
        this.queue.shift();
        this.persist();
      }
      if (this.queue.length === 0) {
        // Los datos guardados tenían cambios provisionales: se vuelven a leer del servidor.
        this.cache.clear();
        this.persist();
      }
      return sent;
    })()
      .then((sent) => {
        this.flushing = null;
        this.emitStatus();
        if (sent > 0) this.emit("tickets", "floor", "groups", "payments", "shift", "time_entries");
      })
      .catch(() => {
        this.flushing = null;
        this.emitStatus();
      });
    return this.flushing;
  }

  private async apply(op: QueuedOp): Promise<void> {
    const map = (id: Id) => this.idMap[id] ?? id;
    switch (op.kind) {
      case "addLine": {
        const ticket = await this.inner.addLine(op.tableId, op.menuItemId, {
          note: op.note ?? undefined, staffId: op.staffId, modifiers: op.modifiers, course: op.course,
        });
        const picked = (op.modifiers ?? []).map((m) => m.optionId).sort().join("|");
        const line = ticket.lines.find(
          (l) =>
            l.status === "draft" && l.menuItemId === op.menuItemId && l.note === op.note &&
            (op.course === undefined || l.course === op.course) && l.modifiers.map((m) => m.optionId).sort().join("|") === picked,
        );
        if (line && op.localLineId) this.idMap[op.localLineId] = line.id;
        if (line && op.qty > 1) await this.inner.setDraftLineQty(line.id, line.qty + op.qty - 1);
        return;
      }
      case "setDraftLineQty":
        await this.inner.setDraftLineQty(map(op.lineId), op.qty);
        return;
      case "setLineCourse":
        await this.inner.setLineCourse(map(op.lineId), op.course);
        return;
      case "fireCourse":
        try {
          await this.inner.fireCourse(op.tableId, op.course);
        } catch (err) {
          // Ya lo marchó otro dispositivo.
          if (!(err instanceof RepositoryError && err.code === "invalid")) throw err;
        }
        return;
      case "markLineServed":
        await this.inner.markLineServed(map(op.lineId));
        return;
      case "setGuests":
        await this.inner.setGuests(op.tableId, op.guests);
        return;
      case "sendDraftLines":
        try {
          await this.inner.sendDraftLines(op.tableId);
        } catch (err) {
          // Otro dispositivo ya los envió: no es un error para el camarero.
          if (!(err instanceof RepositoryError && err.code === "invalid")) throw err;
        }
        return;
      case "markLineReady":
        await this.inner.markLineReady(map(op.lineId));
        return;
      case "reopenLine":
        await this.inner.reopenLine(map(op.lineId));
        return;
      case "setTableStatus":
        await this.inner.setTableStatus(op.tableId, op.status);
        return;
      case "checkoutTable":
        await this.inner.checkoutTable(op.input);
        return;
      case "clock":
        await this.inner.clock(op.staffId, op.action, { at: op.at });
        return;
    }
  }

  // ─── Resto: requieren conexión ───────────────────────────────────────────────

  updateSettings: Repository["updateSettings"] = (patch) => this.inner.updateSettings(patch);
  saveFloorLayout: Repository["saveFloorLayout"] = (zoneId, elements) => this.inner.saveFloorLayout(zoneId, elements);
  deleteFloorElement: Repository["deleteFloorElement"] = (id) => this.inner.deleteFloorElement(id);
  createTableGroup: Repository["createTableGroup"] = (ids) => this.inner.createTableGroup(ids);
  dissolveTableGroup: Repository["dissolveTableGroup"] = (id) => this.inner.dissolveTableGroup(id);
  upsertMenuItem: Repository["upsertMenuItem"] = (input) => this.inner.upsertMenuItem(input);
  deleteMenuItem: Repository["deleteMenuItem"] = (id) => this.inner.deleteMenuItem(id);
  previewTipDistribution: Repository["previewTipDistribution"] = (mode) => this.inner.previewTipDistribution(mode);
  closeShift: Repository["closeShift"] = (mode) => this.inner.closeShift(mode);
  verifyPin: Repository["verifyPin"] = (pin, opts) => this.inner.verifyPin(pin, opts);
  lockSession: Repository["lockSession"] = () => this.inner.lockSession();
  upsertStaff: Repository["upsertStaff"] = (input) => this.inner.upsertStaff(input);
  setStaffPin: Repository["setStaffPin"] = (id, pin) => this.inner.setStaffPin(id, pin);
  // El PIN se comprueba en servidor: el kiosco y las correcciones exigen conexión.
  clockByPin: Repository["clockByPin"] = (pin, action) => this.inner.clockByPin(pin, action);
  correctWorkSession: Repository["correctWorkSession"] = (input) => this.inner.correctWorkSession(input);
  listDevices: Repository["listDevices"] = () => this.inner.listDevices();
  revokeDevice: Repository["revokeDevice"] = (id) => this.inner.revokeDevice(id);
  listDeviceLinks: Repository["listDeviceLinks"] = (opts) => this.inner.listDeviceLinks(opts);
  getPrintedLink: Repository["getPrintedLink"] = (role) => this.inner.getPrintedLink(role);
  rotatePrintedLink: Repository["rotatePrintedLink"] = (role, opts) => this.inner.rotatePrintedLink(role, opts);
  createTemporaryLink: Repository["createTemporaryLink"] = (input) => this.inner.createTemporaryLink(input);
  revokeDeviceLink: Repository["revokeDeviceLink"] = (id, opts) => this.inner.revokeDeviceLink(id, opts);
  redeemDeviceLink: Repository["redeemDeviceLink"] = (token, label) => this.inner.redeemDeviceLink(token, label);
  confirmManagerBinding: Repository["confirmManagerBinding"] = (id, code) => this.inner.confirmManagerBinding(id, code);
  getManagerBindRequest: Repository["getManagerBindRequest"] = (id) => this.inner.getManagerBindRequest(id);
  listManagerBindRequests: Repository["listManagerBindRequests"] = () => this.inner.listManagerBindRequests();
  decideManagerBindRequest: Repository["decideManagerBindRequest"] = (id, approve) => this.inner.decideManagerBindRequest(id, approve);
  upsertRotaShift: Repository["upsertRotaShift"] = (input) => this.inner.upsertRotaShift(input);
  deleteRotaShift: Repository["deleteRotaShift"] = (id) => this.inner.deleteRotaShift(id);
  requestShiftSwap: Repository["requestShiftSwap"] = (input) => this.inner.requestShiftSwap(input);
  resolveShiftSwap: Repository["resolveShiftSwap"] = (input) => this.inner.resolveShiftSwap(input);

  // Reservas: se consultan sin red (lo último guardado); cambiarlas exige conexión.
  listReservations(range: { from: IsoDateTime; to: IsoDateTime }) {
    return this.read("listReservations", [range], () => this.inner.listReservations(range));
  }
  upsertReservation: Repository["upsertReservation"] = (input) => this.inner.upsertReservation(input);
  setReservationStatus: Repository["setReservationStatus"] = (id, status) => this.inner.setReservationStatus(id, status);
  seatReservation: Repository["seatReservation"] = (id, tableId) => this.inner.seatReservation(id, tableId);
  // Carta QR: los pedidos de clientes llegan por el servidor; sin red no hay nada nuevo que ver.
  listTableMenuLinks: Repository["listTableMenuLinks"] = () => this.inner.listTableMenuLinks();
  renewTableMenuLink: Repository["renewTableMenuLink"] = (tableId) => this.inner.renewTableMenuLink(tableId);
  listGuestRequests() {
    return this.read("listGuestRequests", [], () => this.inner.listGuestRequests());
  }
  resolveGuestRequest: Repository["resolveGuestRequest"] = (id, action, opts) => this.inner.resolveGuestRequest(id, action, opts);

  listRotaShifts(range: { from: string; to: string }) {
    return this.read("listRotaShifts", [range], () => this.inner.listRotaShifts(range));
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    const off = this.inner.subscribe(listener);
    return () => {
      this.listeners.delete(listener);
      off();
    };
  }
}

/** Interfaz que la UI usa para mostrar el estado de la cola (si el repositorio la tiene). */
export type OfflineAware = Pick<
  OfflineRepository,
  "getOfflineStatus" | "onOfflineStatus" | "clearSyncFailures" | "setSimulatedOffline" | "flush" | "dispose"
>;

export function isOfflineAware(repo: unknown): repo is OfflineAware {
  return typeof (repo as OfflineAware | null)?.getOfflineStatus === "function";
}

/**
 * Envuelve el repositorio con la cola offline. Lo que no forma parte de `Repository`
 * (p. ej. utilidades de la demo como `reset()`) se reenvía al repositorio original.
 */
export function withOfflineQueue<R extends Repository>(inner: R, opts: OfflineOptions = {}): R & OfflineAware {
  const offline = new OfflineRepository(inner, opts);
  return new Proxy(offline, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      const value = (inner as unknown as Record<PropertyKey, unknown>)[prop];
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(inner) : value;
    },
  }) as unknown as R & OfflineAware;
}
