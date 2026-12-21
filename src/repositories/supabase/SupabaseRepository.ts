import { validateZoneBackground } from "../../domain/floor";
import type { PostgrestError, RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { computeSettlement, linesSubtotal, summarizePayments } from "../../domain/checkout";
import { normalizeElement } from "../../domain/floor";
import { linkStatus } from "../../domain/types";
import { bindDeviceWithToken, confirmManagerBinding, getManagerBindRequest } from "./session";
import { distributeTips } from "../../domain/tips";
import { MAX_GUESTS, resolveModifiers, sameModifiers, sortMenu, validateMenuItemInput, type MenuItemInput } from "../../domain/menu";
import { ZONE_COLUMNS, GUEST_REQUEST_COLUMNS, RESTAURANT_COLUMNS, toGuestRequest, type GuestRequestRow } from "./mappers";
import type { GuestRequest, TableMenuLink } from "../../domain/guest";
import {
  reservationConflicts,
  sortReservations,
  validateReservation,
  type Reservation,
  type ReservationInput,
  type ReservationStatus,
} from "../../domain/reservations";
import { firesOnSend, isHeld, MAX_DISCOUNT_PCT, MIN_ADJUST_REASON, planCheckout } from "../../domain/order";
import { workedHoursByStaff } from "../../domain/timeTracking";
import { addDays, parseLocalDate, slotTimes, validateRotaShiftInput, type LocalDate, type RotaShift, type RotaShiftInput, type ShiftSwapRequest, type ShiftSwapResolution } from "../../domain/rota";
import type { SessionCorrection } from "../../domain/timeReport";
import type {
  BoundDevice,
  Course,
  CashSummary,
  ClosedOrder,
  ClockAction,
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
  RepositoryError,
  isValidPin,
  type AddLineOptions,
  type ChangeListener,
  type ChangedEntity,
  type CheckoutInput,
  type LineAdjustment,
  type Repository,
  type RepositoryErrorCode,
  type StaffInput,
} from "../Repository";
import {
  BOUND_DEVICE_COLUMNS,
  DEVICE_LINK_COLUMNS,
  STAFF_COLUMNS,
  TABLE_GROUP_COLUMNS,
  ROTA_COLUMNS,
  toRotaShift,
  type RotaShiftRow,
  TICKET_SELECT,
  MENU_ITEM_COLUMNS,
  RESERVATION_COLUMNS,
  toReservation,
  type ReservationRow,
  TIME_SESSION_SELECT,
  sessionsToTimeEntries,
  type TimeSessionRow,
  fromFloorElementLayout,
  toBoundDevice,
  toManagerBindRequest,
  MANAGER_REQUEST_COLUMNS,
  type ManagerBindRequestRow,
  toDeviceLink,
  toFloorElement,
  toMenuItem,
  toPayment,
  toRestaurant,
  toShift,
  toStaff,
  toTableGroup,
  toTicket,
  toTimeEntry,
  toZone,
  type BoundDeviceRow,
  type DeviceLinkRow,
  type FloorElementRow,
  type MenuItemRow,
  type PaymentRow,
  type RestaurantRow,
  type ShiftRow,
  type StaffRow,
  type TableGroupRow,
  type TicketLineRow,
  type TicketRow,
  type TimeEntryRow,
  type ZoneRow,
} from "./mappers";

/** Tabla de Postgres → entidad que se notifica a la UI. */
const REALTIME_TABLES: Record<string, ChangedEntity> = {
  restaurants: "restaurant",
  zones: "floor",
  tables: "floor",
  table_groups: "groups",
  orders: "tickets",
  order_items: "tickets",
  payments: "payments",
  cash_shifts: "shift",
  staff_members: "staff",
  time_entries: "time_entries",
  time_entry_breaks: "time_entries",
  shifts: "rota",
  reservations: "reservations",
  guest_requests: "guest_requests",
  bound_devices: "devices",
  manager_bind_requests: "devices",
  menu_items: "menu",
};

const FLOOR_BUCKET = "floor-plans";

const PRINTED_LABEL: Record<DeviceRole, string> = { waiter: "QR Sala", kitchen: "QR Cocina / Barra", manager: "QR Gerente" };

const ERROR_CODES: Record<string, RepositoryErrorCode> = {
  "42501": "forbidden", // RLS / permisos / raise ... errcode 42501
  P0002: "not_found",
  P0001: "conflict",
  "23505": "conflict",
  "23503": "conflict",
  "22023": "invalid",
  "23514": "invalid",
  PGRST116: "not_found", // .single() sin filas
};

export function toRepoError(error: PostgrestError | Error): RepositoryError {
  // supabase-js devuelve los fallos de red como error sin código («TypeError: Failed to fetch»).
  if ("code" in error && typeof error.code === "string" && error.code !== "") {
    return new RepositoryError(ERROR_CODES[error.code] ?? "invalid", error.message);
  }
  return new RepositoryError("network", error.message || "Sin conexión con el servidor");
}

/** Desenvuelve `{ data, error }` de supabase-js lanzando `RepositoryError`. */
function unwrap<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw toRepoError(res.error);
  return res.data as T;
}

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export interface SupabaseRepositoryOptions {
  /** Origen para construir las URLs de vinculación (por defecto, el de la app). */
  linkBaseUrl?: string;
}

/**
 * Implementación de producción sobre Supabase.
 *
 * - Todas las consultas filtran explícitamente por `restaurant_id`, además de
 *   la RLS del servidor (defensa en profundidad).
 * - Las operaciones sensibles van por RPC (`checkout_table`, `close_shift`,
 *   `verify_staff_pin`, `clock_staff`, `rotate_printed_link`…).
 */
export class SupabaseRepository implements Repository {
  readonly kind = "supabase" as const;
  private channel: RealtimeChannel | null = null;
  private readonly listeners = new Set<ChangeListener>();
  private readonly linkBaseUrl: string;

  constructor(
    private readonly db: SupabaseClient,
    readonly restaurantId: Id,
    options: SupabaseRepositoryOptions = {},
  ) {
    this.linkBaseUrl = options.linkBaseUrl ?? (typeof window !== "undefined" ? window.location.origin : "https://turnofacil.es");
  }

  private async run<T>(query: PromiseLike<{ data: T | null; error: PostgrestError | null }>): Promise<T> {
    try {
      return unwrap(await query);
    } catch (err) {
      if (err instanceof RepositoryError) throw err;
      throw toRepoError(err as Error);
    }
  }

  // ─── Local ─────────────────────────────────────────────────────────────────

  async getRestaurant(): Promise<Restaurant> {
    const row = await this.run(
      this.db.from("restaurants").select(RESTAURANT_COLUMNS).eq("id", this.restaurantId).single<RestaurantRow>(),
    );
    return toRestaurant(row);
  }

  async updateSettings(patch: Partial<RestaurantSettings>): Promise<Restaurant> {
    const row = await this.run(
      this.db
        .from("restaurants")
        .update({
          ...(patch.name !== undefined && { name: patch.name.trim() }),
          ...(patch.alertMinutes !== undefined && { alert_minutes: patch.alertMinutes }),
          ...(patch.hasKitchenDisplay !== undefined && { has_kitchen_display: patch.hasKitchenDisplay }),
          ...(patch.tipSplitMode !== undefined && { tip_split_mode: patch.tipSplitMode }),
          ...(patch.guestOrdering !== undefined && { guest_ordering: patch.guestOrdering }),
        })
        .eq("id", this.restaurantId)
        .select(RESTAURANT_COLUMNS)
        .single<RestaurantRow>(),
    );
    return toRestaurant(row);
  }

  // ─── Plano ─────────────────────────────────────────────────────────────────

  async listZones(): Promise<Zone[]> {
    const rows = await this.run(
      this.db.from("zones").select(ZONE_COLUMNS).eq("restaurant_id", this.restaurantId).order("sort_order").returns<ZoneRow[]>(),
    );
    return rows.map(toZone);
  }

  /** Fotos de fondo: bucket público `floor-plans`, carpeta por local (solo el gerente escribe en la suya). */
  async setZoneBackground(zoneId: Id, input: { image?: Blob | null; opacity?: number }): Promise<Zone> {
    const error = validateZoneBackground(input);
    if (error) throw new RepositoryError("invalid", error);
    const current = await this.run(
      this.db.from("zones").select(ZONE_COLUMNS).eq("restaurant_id", this.restaurantId).eq("id", zoneId).single<ZoneRow>(),
    );
    const patch: Record<string, unknown> = {};
    if (input.opacity !== undefined) patch.background_opacity = input.opacity;
    if (input.image !== undefined) {
      if (input.image) {
        const ext = input.image.type === "image/png" ? "png" : input.image.type === "image/webp" ? "webp" : "jpg";
        const path = `${this.restaurantId}/${zoneId}-${crypto.randomUUID()}.${ext}`;
        const up = await this.db.storage.from(FLOOR_BUCKET).upload(path, input.image, { contentType: input.image.type, upsert: false });
        if (up.error) throw new RepositoryError("invalid", `No se pudo subir la foto: ${up.error.message}`);
        patch.background_url = this.db.storage.from(FLOOR_BUCKET).getPublicUrl(path).data.publicUrl;
      } else {
        patch.background_url = null;
      }
    }
    const row = await this.run(
      this.db.from("zones").update(patch).eq("restaurant_id", this.restaurantId).eq("id", zoneId).select(ZONE_COLUMNS).single<ZoneRow>(),
    );
    // La foto anterior ya no se usa: se borra (si falla, solo queda un fichero huérfano).
    const old = current.background_url?.split(`/${FLOOR_BUCKET}/`)[1];
    if (input.image !== undefined && old) await this.db.storage.from(FLOOR_BUCKET).remove([decodeURIComponent(old)]).catch(() => undefined);
    return toZone(row);
  }

  async listFloorElements(zoneId?: Id): Promise<FloorElement[]> {
    let q = this.db
      .from("tables")
      .select("id, restaurant_id, zone_id, label, shape, style, seats, x_pct, y_pct, w_pct, h_pct, rotation_deg, status")
      .eq("restaurant_id", this.restaurantId)
      .is("archived_at", null);
    if (zoneId) q = q.eq("zone_id", zoneId);
    const rows = await this.run(q.order("created_at").returns<FloorElementRow[]>());
    return rows.map(toFloorElement);
  }

  async saveFloorLayout(zoneId: Id, elements: FloorElement[]): Promise<FloorElement[]> {
    if (elements.some((e) => e.zoneId !== zoneId)) throw new RepositoryError("invalid", "Hay elementos de otra zona");
    const prepared = elements.map((e) => normalizeElement({ ...e, id: isUuid(e.id) ? e.id : crypto.randomUUID() }));

    const existing = await this.listFloorElements(zoneId);
    const keep = new Set(prepared.map((e) => e.id));
    const removedIds = existing.filter((e) => !keep.has(e.id)).map((e) => e.id);
    // Primero las bajas: si alguna mesa tiene comanda abierta el servidor lo rechaza y no se toca nada más.
    // Las mesas con historial de comandas se archivan en servidor (no se pierden los cobros).
    if (removedIds.length > 0) {
      await this.run(this.db.rpc("delete_floor_elements", { p_ids: removedIds }));
    }
    if (prepared.length > 0) {
      await this.run(
        this.db.from("tables").upsert(prepared.map((e) => fromFloorElementLayout(e, this.restaurantId)), { onConflict: "id" }),
      );
    }
    return this.listFloorElements(zoneId);
  }

  async setTableStatus(tableId: Id, status: TableStatus): Promise<void> {
    await this.run(this.db.from("tables").update({ status }).eq("restaurant_id", this.restaurantId).eq("id", tableId));
  }

  async deleteFloorElement(elementId: Id): Promise<void> {
    await this.run(this.db.rpc("delete_floor_elements", { p_ids: [elementId] }));
  }

  async listTableGroups(): Promise<TableGroup[]> {
    const rows = await this.run(
      this.db
        .from("table_groups")
        .select(TABLE_GROUP_COLUMNS)
        .eq("restaurant_id", this.restaurantId)
        .eq("status", "active")
        .returns<TableGroupRow[]>(),
    );
    return rows.map(toTableGroup);
  }

  async createTableGroup(memberIds: Id[]): Promise<TableGroup> {
    const ids = [...new Set(memberIds)];
    if (ids.length < 2) throw new RepositoryError("invalid", "Selecciona al menos dos mesas para unirlas");
    const groups = await this.listTableGroups();
    if (groups.some((g) => g.memberIds.some((id) => ids.includes(id)))) {
      throw new RepositoryError("conflict", "Alguna de las mesas ya está unida a otra");
    }
    const labels = new Map((await this.listFloorElements()).map((e) => [e.id, e.label]));
    const row = await this.run(
      this.db
        .from("table_groups")
        .insert({
          restaurant_id: this.restaurantId,
          label: ids.map((id) => labels.get(id) ?? "?").join(" + "),
          primary_table_id: ids[0],
          member_table_ids: ids,
        })
        .select(TABLE_GROUP_COLUMNS)
        .single<TableGroupRow>(),
    );
    return toTableGroup(row);
  }

  async dissolveTableGroup(groupId: Id): Promise<void> {
    await this.run(this.db.from("table_groups").delete().eq("restaurant_id", this.restaurantId).eq("id", groupId));
  }

  // ─── Carta y comandas ──────────────────────────────────────────────────────

  async listMenuItems(opts: { includeUnavailable?: boolean } = {}): Promise<MenuItem[]> {
    let q = this.db
      .from("menu_items")
      .select(MENU_ITEM_COLUMNS)
      .eq("restaurant_id", this.restaurantId);
    if (!opts.includeUnavailable) q = q.eq("active", true);
    const rows = await this.run(q.returns<MenuItemRow[]>());
    return sortMenu(rows.map(toMenuItem));
  }

  async upsertMenuItem(input: MenuItemInput): Promise<MenuItem> {
    const check = validateMenuItemInput(input);
    if (!check.ok) throw new RepositoryError("invalid", check.error);
    const v = check.value;
    const values = {
      name: v.name,
      category: v.category,
      price_cents: v.priceCents,
      station: v.station,
      ...(v.active !== undefined && { active: v.active }),
      ...(v.sortOrder !== undefined && { sort_order: v.sortOrder }),
      ...(v.allergens !== undefined && { allergens: v.allergens }),
      ...(v.modifierGroups !== undefined && { modifier_groups: v.modifierGroups }),
      ...(v.course !== undefined && { course: v.course }),
    };
    const q = v.id
      ? this.db.from("menu_items").update(values).eq("restaurant_id", this.restaurantId).eq("id", v.id)
      : this.db.from("menu_items").insert({ ...values, restaurant_id: this.restaurantId });
    const row = await this.run(q.select(MENU_ITEM_COLUMNS).single<MenuItemRow>());
    return toMenuItem(row);
  }

  async deleteMenuItem(menuItemId: Id): Promise<void> {
    const rows = await this.run(
      this.db.from("menu_items").delete().eq("restaurant_id", this.restaurantId).eq("id", menuItemId).select("id"),
    );
    if (rows.length === 0) throw new RepositoryError("forbidden", "No se pudo quitar el producto (¿permisos de gerente?)");
  }

  async listOpenTickets(): Promise<Ticket[]> {
    const rows = await this.run(
      this.db.from("orders").select(TICKET_SELECT).eq("restaurant_id", this.restaurantId).eq("status", "open").returns<TicketRow[]>(),
    );
    return rows.map(toTicket);
  }

  async getOpenTicket(tableId: Id): Promise<Ticket | null> {
    const row = await this.run(
      this.db
        .from("orders")
        .select(TICKET_SELECT)
        .eq("restaurant_id", this.restaurantId)
        .eq("table_id", tableId)
        .eq("status", "open")
        .maybeSingle<TicketRow>(),
    );
    return row ? toTicket(row) : null;
  }

  private async getOrOpenTicket(tableId: Id, staffId?: Id): Promise<Ticket> {
    const current = await this.getOpenTicket(tableId);
    if (current) return current;
    const res = await this.db
      .from("orders")
      .insert({ restaurant_id: this.restaurantId, table_id: tableId, opened_by_staff_id: staffId ?? null })
      .select(TICKET_SELECT)
      .single<TicketRow>();
    // Si otro camarero abrió la comanda a la vez, usamos la suya.
    if (res.error?.code === "23505") {
      const again = await this.getOpenTicket(tableId);
      if (again) return again;
    }
    return toTicket(unwrap(res));
  }

  async addLine(tableId: Id, menuItemId: Id, opts: AddLineOptions = {}): Promise<Ticket> {
    const row = await this.run(
      this.db
        .from("menu_items")
        .select(MENU_ITEM_COLUMNS)
        .eq("restaurant_id", this.restaurantId)
        .eq("id", menuItemId)
        .eq("active", true)
        .maybeSingle<MenuItemRow>(),
    );
    if (!row) throw new RepositoryError("not_found", "Producto no disponible");
    const item = toMenuItem(row);
    const resolved = resolveModifiers(item, opts.modifiers ?? []);
    if (!resolved.ok) throw new RepositoryError("invalid", resolved.error);
    const course = opts.course === undefined ? item.course : opts.course;

    const ticket = await this.getOrOpenTicket(tableId, opts.staffId);
    const note = opts.note?.trim() || null;
    const existing = ticket.lines.find(
      (l) => l.status === "draft" && l.menuItemId === item.id && l.note === note && l.course === course && sameModifiers(l.modifiers, resolved.modifiers),
    );
    if (existing) {
      await this.run(
        this.db.from("order_items").update({ qty: existing.qty + 1 }).eq("restaurant_id", this.restaurantId).eq("id", existing.id),
      );
    } else {
      // Nombre, precio (con extras), estación y alérgenos los vuelve a poner el servidor desde la carta.
      await this.run(
        this.db.from("order_items").insert({
          restaurant_id: this.restaurantId,
          order_id: ticket.id,
          menu_item_id: item.id,
          title: item.name,
          unit_price_cents: resolved.unitPriceCents,
          qty: 1,
          station: item.station,
          notes: note ?? "",
          modifiers: resolved.modifiers,
          allergens: item.allergens,
          course,
        }),
      );
    }
    await this.run(
      this.db
        .from("tables")
        .update({ status: "occupied" })
        .eq("restaurant_id", this.restaurantId)
        .eq("id", tableId)
        .in("status", ["free", "cleaning"]),
    );
    return (await this.getOpenTicket(tableId))!;
  }

  private async tableOfLine(lineId: Id): Promise<{ tableId: Id; sentAt: string | null }> {
    const line = await this.run(
      this.db
        .from("order_items")
        .select("id, sent_at, orders!inner(table_id)")
        .eq("restaurant_id", this.restaurantId)
        .eq("id", lineId)
        .maybeSingle<{ id: string; sent_at: string | null; orders: { table_id: string } }>(),
    );
    if (!line) throw new RepositoryError("not_found", "Línea no encontrada");
    return { tableId: line.orders.table_id, sentAt: line.sent_at };
  }

  private async openTicketOrFail(tableId: Id): Promise<Ticket> {
    const ticket = await this.getOpenTicket(tableId);
    if (!ticket) throw new RepositoryError("not_found", "La mesa no tiene comanda");
    return ticket;
  }

  async setLineCourse(lineId: Id, course: Course | null): Promise<Ticket> {
    const { tableId, sentAt } = await this.tableOfLine(lineId);
    if (sentAt !== null) throw new RepositoryError("conflict", "La línea ya se envió a barra/cocina");
    await this.run(this.db.from("order_items").update({ course }).eq("restaurant_id", this.restaurantId).eq("id", lineId).is("sent_at", null));
    return this.openTicketOrFail(tableId);
  }

  async fireCourse(tableId: Id, course: Course): Promise<Ticket> {
    const ticket = await this.openTicketOrFail(tableId);
    const ids = ticket.lines.filter((l) => isHeld(l) && l.course === course).map((l) => l.id);
    if (ids.length === 0) throw new RepositoryError("invalid", "No hay nada esperando de ese tiempo");
    await this.run(
      this.db
        .from("order_items")
        .update({ fired_at: new Date().toISOString() })
        .eq("restaurant_id", this.restaurantId)
        .in("id", ids)
        .is("fired_at", null),
    );
    return this.openTicketOrFail(tableId);
  }

  async markLineServed(lineId: Id): Promise<void> {
    await this.run(
      this.db
        .from("order_items")
        .update({ served_at: new Date().toISOString() })
        .eq("restaurant_id", this.restaurantId)
        .eq("id", lineId)
        .is("served_at", null),
    );
  }

  async setGuests(tableId: Id, guests: number | null): Promise<Ticket> {
    if (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS)) {
      throw new RepositoryError("invalid", "Número de comensales no válido");
    }
    const ticket = await this.getOrOpenTicket(tableId);
    await this.run(this.db.from("orders").update({ guests }).eq("restaurant_id", this.restaurantId).eq("id", ticket.id));
    await this.run(
      this.db.from("tables").update({ status: "occupied" }).eq("restaurant_id", this.restaurantId).eq("id", tableId).in("status", ["free", "cleaning"]),
    );
    return this.openTicketOrFail(tableId);
  }

  /** Las RPC de gerente devuelven 'bad_pin' (en vez de error) para que el intento fallido quede registrado. */
  private checkManagerResult(result: unknown): void {
    if (result === "bad_pin") throw new RepositoryError("forbidden", "PIN de gerente incorrecto");
  }

  async adjustLine(input: LineAdjustment): Promise<Ticket> {
    const reason = input.reason.trim();
    if (input.action !== "uncomp" && reason.length < MIN_ADJUST_REASON) throw new RepositoryError("invalid", "Escribe el motivo");
    const { tableId } = await this.tableOfLine(input.lineId);
    this.checkManagerResult(
      await this.run(
        this.db.rpc("adjust_order_line", {
          p_line_id: input.lineId,
          p_action: input.action,
          p_reason: reason,
          p_manager_pin: input.managerPin ?? null,
        }),
      ),
    );
    return this.openTicketOrFail(tableId);
  }

  async setDiscount(input: { tableId: Id; pct: number; reason: string; managerPin?: string }): Promise<Ticket> {
    if (!Number.isInteger(input.pct) || input.pct < 0 || input.pct > MAX_DISCOUNT_PCT) throw new RepositoryError("invalid", "Descuento no válido");
    const reason = input.reason.trim();
    if (input.pct > 0 && reason.length < MIN_ADJUST_REASON) throw new RepositoryError("invalid", "Escribe el motivo");
    this.checkManagerResult(
      await this.run(
        this.db.rpc("set_order_discount", {
          p_table_id: input.tableId,
          p_pct: input.pct,
          p_reason: reason,
          p_manager_pin: input.managerPin ?? null,
        }),
      ),
    );
    return this.openTicketOrFail(input.tableId);
  }

  async setDraftLineQty(lineId: Id, qty: number): Promise<Ticket> {
    if (!Number.isInteger(qty) || qty < 0) throw new RepositoryError("invalid", "Cantidad no válida");
    const line = await this.run(
      this.db
        .from("order_items")
        .select("id, order_id, sent_at, orders!inner(table_id)")
        .eq("restaurant_id", this.restaurantId)
        .eq("id", lineId)
        .single<Pick<TicketLineRow, "id" | "order_id" | "sent_at"> & { orders: { table_id: string } }>(),
    );
    if (line.sent_at !== null) throw new RepositoryError("conflict", "La línea ya se envió a barra/cocina");
    const q = this.db.from("order_items");
    await this.run(
      qty === 0
        ? q.delete().eq("restaurant_id", this.restaurantId).eq("id", lineId)
        : q.update({ qty }).eq("restaurant_id", this.restaurantId).eq("id", lineId),
    );
    const ticket = await this.getOpenTicket(line.orders.table_id);
    if (!ticket) throw new RepositoryError("not_found", "Comanda no encontrada");
    return ticket;
  }

  async sendDraftLines(tableId: Id): Promise<Ticket> {
    const ticket = await this.getOpenTicket(tableId);
    if (!ticket || !ticket.lines.some((l) => l.status === "draft")) {
      throw new RepositoryError("invalid", "No hay nada pendiente de enviar");
    }
    const { hasKitchenDisplay } = await this.getRestaurant();
    const at = new Date().toISOString();
    // Primeros (o sin tiempo) salen ya; segundos y postres esperan a «Marchar». Sin pantalla, todo sale.
    const drafts = ticket.lines.filter((l) => l.status === "draft");
    const fire = drafts.filter((l) => !hasKitchenDisplay || firesOnSend(l.course)).map((l) => l.id);
    const hold = drafts.filter((l) => !fire.includes(l.id)).map((l) => l.id);
    for (const [ids, firedAt] of [[fire, at], [hold, null]] as const) {
      if (ids.length === 0) continue;
      await this.run(
        this.db
          .from("order_items")
          .update({ status: hasKitchenDisplay ? "pending" : "ready", sent_at: at, fired_at: firedAt, ready_at: hasKitchenDisplay ? null : at })
          .eq("restaurant_id", this.restaurantId)
          .in("id", ids)
          .is("sent_at", null),
      );
    }
    return (await this.getOpenTicket(tableId))!;
  }

  async markLineReady(lineId: Id): Promise<void> {
    await this.run(
      this.db
        .from("order_items")
        .update({ status: "ready", ready_at: new Date().toISOString() })
        .eq("restaurant_id", this.restaurantId)
        .eq("id", lineId)
        .not("sent_at", "is", null),
    );
  }

  async reopenLine(lineId: Id): Promise<void> {
    await this.run(
      this.db
        .from("order_items")
        .update({ status: "pending", ready_at: null })
        .eq("restaurant_id", this.restaurantId)
        .eq("id", lineId)
        .eq("status", "ready"),
    );
  }

  // ─── Reservas ──────────────────────────────────────────────────────────────

  async listReservations(range: { from: IsoDateTime; to: IsoDateTime }): Promise<Reservation[]> {
    const rows = await this.run(
      this.db
        .from("reservations")
        .select(RESERVATION_COLUMNS)
        .eq("restaurant_id", this.restaurantId)
        .or(`and(starts_at.gte.${range.from},starts_at.lte.${range.to}),and(kind.eq.walkin,status.eq.waiting)`)
        .order("starts_at")
        .limit(500)
        .returns<ReservationRow[]>(),
    );
    return sortReservations(rows.map(toReservation));
  }

  async upsertReservation(input: ReservationInput): Promise<Reservation> {
    const check = validateReservation(input);
    if (!check.ok) throw new RepositoryError("invalid", check.error);
    const v = check.value;
    if (v.kind === "booking" && v.tableIds.length > 0) {
      // Comprobación amable (la definitiva sería una restricción; aquí basta con avisar al reservar).
      const day = Date.parse(v.at);
      const others = await this.listReservations({
        from: new Date(day - 12 * 3_600_000).toISOString(),
        to: new Date(day + 12 * 3_600_000).toISOString(),
      });
      const conflict = reservationConflicts({ id: v.id, at: v.at, durationMin: v.durationMin, tableIds: v.tableIds }, others)[0];
      if (conflict) throw new RepositoryError("conflict", `Esa mesa ya está reservada a esa hora (${conflict.name})`);
    }
    const values = {
      kind: v.kind,
      name: v.name,
      phone: v.phone,
      party_size: v.partySize,
      starts_at: v.at,
      duration_min: v.durationMin,
      table_ids: v.tableIds,
      note: v.note,
    };
    const q = v.id
      ? this.db.from("reservations").update(values).eq("restaurant_id", this.restaurantId).eq("id", v.id)
      : this.db.from("reservations").insert({ ...values, restaurant_id: this.restaurantId, status: v.kind === "walkin" ? "waiting" : "booked" });
    return toReservation(await this.run(q.select(RESERVATION_COLUMNS).single<ReservationRow>()));
  }

  async setReservationStatus(id: Id, status: Exclude<ReservationStatus, "seated">): Promise<Reservation> {
    const row = await this.run(
      this.db
        .from("reservations")
        .update({ status, seated_at: null })
        .eq("restaurant_id", this.restaurantId)
        .eq("id", id)
        .select(RESERVATION_COLUMNS)
        .single<ReservationRow>(),
    );
    return toReservation(row);
  }

  async seatReservation(id: Id, tableId: Id): Promise<Reservation> {
    const row = await this.run(this.db.rpc("seat_reservation", { p_reservation_id: id, p_table_id: tableId }).single<ReservationRow>());
    return toReservation(row);
  }

  // ─── Carta QR en las mesas ─────────────────────────────────────────────────

  private menuUrl(token: string): string {
    return `${this.linkBaseUrl}/carta?t=${encodeURIComponent(token)}`;
  }

  async listTableMenuLinks(): Promise<TableMenuLink[]> {
    const rows = (await this.run(this.db.rpc("table_menu_links", { p_restaurant_id: this.restaurantId }))) as { table_id: string; token: string }[];
    return rows.map((r) => ({ tableId: r.table_id, token: r.token, url: this.menuUrl(r.token) }));
  }

  async renewTableMenuLink(tableId: Id): Promise<TableMenuLink> {
    const token = (await this.run(this.db.rpc("renew_table_menu_link", { p_table_id: tableId }))) as string;
    return { tableId, token, url: this.menuUrl(token) };
  }

  async listGuestRequests(): Promise<GuestRequest[]> {
    const rows = await this.run(
      this.db
        .from("guest_requests")
        .select(GUEST_REQUEST_COLUMNS)
        .eq("restaurant_id", this.restaurantId)
        .eq("status", "pending")
        .order("created_at")
        .returns<GuestRequestRow[]>(),
    );
    return rows.map(toGuestRequest);
  }

  async resolveGuestRequest(id: Id, action: "accept" | "reject" | "done", opts: { staffId?: Id } = {}): Promise<void> {
    await this.run(this.db.rpc("resolve_guest_request", { p_request_id: id, p_action: action, p_staff_id: opts.staffId ?? null }));
  }

  // ─── Caja ──────────────────────────────────────────────────────────────────

  async getCurrentShift(): Promise<Shift> {
    const row = await this.run(this.db.rpc("current_shift", { p_restaurant_id: this.restaurantId }).single<ShiftRow>());
    return toShift(row);
  }

  async listShiftPayments(shiftId?: Id): Promise<Payment[]> {
    const id = shiftId ?? (await this.getCurrentShift()).id;
    const rows = await this.run(
      this.db
        .from("tf_checkouts")
        .select("*")
        .eq("restaurant_id", this.restaurantId)
        .eq("shift_id", id)
        .order("paid_at", { ascending: false })
        .returns<PaymentRow[]>(),
    );
    return rows.map(toPayment);
  }

  async listClosedOrders(range: { from: IsoDateTime; to: IsoDateTime }): Promise<ClosedOrder[]> {
    const payments = (
      await this.run(
        this.db
          .from("tf_checkouts")
          .select("*")
          .eq("restaurant_id", this.restaurantId)
          .gte("paid_at", range.from)
          .lte("paid_at", range.to)
          .order("paid_at", { ascending: false })
          .limit(500)
          .returns<PaymentRow[]>(),
      )
    ).map(toPayment);
    const ticketIds = [...new Set(payments.map((p) => p.ticketId).filter((id): id is Id => id !== null))];
    const tickets = new Map<Id, Ticket>();
    for (let i = 0; i < ticketIds.length; i += 100) {
      const rows = await this.run(
        this.db
          .from("orders")
          .select(TICKET_SELECT)
          .eq("restaurant_id", this.restaurantId)
          .in("id", ticketIds.slice(i, i + 100))
          .returns<TicketRow[]>(),
      );
      for (const r of rows) tickets.set(r.id, toTicket(r));
    }
    return payments.map((payment) => {
      const t = payment.ticketId ? tickets.get(payment.ticketId) : undefined;
      return {
        payment,
        lines: t?.lines ?? [],
        openedAt: t?.openedAt ?? null,
        waiterStaffId: t?.waiterStaffId ?? payment.staffId,
        guests: t?.guests ?? null,
        discountPct: t?.discountPct ?? 0,
      };
    });
  }

  async getCashSummary(shiftId?: Id): Promise<CashSummary> {
    return summarizePayments(await this.listShiftPayments(shiftId));
  }

  async checkoutTable(input: CheckoutInput): Promise<Payment> {
    const ticket = await this.getOpenTicket(input.tableId);
    if (!ticket || ticket.lines.length === 0) throw new RepositoryError("invalid", "La mesa no tiene nada que cobrar");
    const plan = planCheckout(ticket, input.part);
    if (!plan.ok) throw new RepositoryError("invalid", plan.error);
    const tipCents = Math.max(0, Math.round(input.tipCents));
    const settlement = computeSettlement({
      method: input.method,
      subtotalCents: plan.amountCents,
      tipCents,
      cardCents: input.cardCents,
      cashGivenCents: input.cashGivenCents,
    });
    if (!settlement.settled && plan.amountCents > 0) throw new RepositoryError("invalid", "El cobro no está completo");
    // El servidor vuelve a calcular el subtotal y rechaza el cobro si no cuadra.
    const row = (await this.run(
      this.db.rpc("checkout_table", {
        p_table_id: input.tableId,
        p_method: input.method,
        p_tip_cents: tipCents,
        p_card_cents: settlement.cardCents,
        p_cash_cents: settlement.cashCents,
        p_staff_id: input.staffId ?? null,
        p_client_op_id: input.clientOpId ?? crypto.randomUUID(),
        p_parts: input.part && "lines" in input.part ? input.part.lines : null,
        p_amount_cents: input.part && "amountCents" in input.part ? input.part.amountCents : null,
      }),
    )) as PaymentRow;
    return toPayment(row);
  }

  async previewTipDistribution(mode: TipSplitMode): Promise<ShiftClosure> {
    const shift = await this.getCurrentShift();
    const closedAt = new Date().toISOString();
    // Margen hacia atrás para incluir a quien fichó antes de abrir el turno.
    const from = new Date(Date.parse(shift.openedAt) - 24 * 3_600_000).toISOString();
    const [totals, staff, entries] = await Promise.all([
      this.getCashSummary(shift.id),
      this.listStaff(),
      this.listTimeEntries({ from, to: closedAt }),
    ]);
    const hours = workedHoursByStaff(entries, shift.openedAt, closedAt);
    const allocations = distributeTips(
      totals.tipsCents,
      staff.filter((s) => s.active).map((s) => ({ staff: s, hoursWorked: hours.get(s.id) ?? 0 })),
      mode,
    );
    return { shift: { ...shift, closedAt, tipSplitMode: mode }, totals, allocations };
  }

  async closeShift(mode: TipSplitMode): Promise<ShiftClosure> {
    const preview = await this.previewTipDistribution(mode);
    const row = await this.run(
      this.db
        .rpc("close_shift", { p_restaurant_id: this.restaurantId, p_mode: mode, p_allocations: preview.allocations })
        .single<ShiftRow>(),
    );
    return { ...preview, shift: toShift(row) };
  }

  // ─── Equipo y fichajes ─────────────────────────────────────────────────────

  async listStaff(): Promise<Staff[]> {
    const rows = await this.run(
      this.db.from("staff_members").select(STAFF_COLUMNS).eq("restaurant_id", this.restaurantId).order("full_name").returns<StaffRow[]>(),
    );
    return rows.map(toStaff);
  }

  async verifyPin(pin: string, opts: { managerOnly?: boolean } = {}): Promise<Staff | null> {
    if (!isValidPin(pin)) return null;
    const rows = (await this.run(
      this.db.rpc("verify_staff_pin", { p_restaurant_id: this.restaurantId, p_pin: pin, p_manager_only: opts.managerOnly ?? false }),
    )) as StaffRow[] | null;
    return rows?.[0] ? toStaff(rows[0]) : null;
  }

  async lockSession(): Promise<void> {
    await this.run(this.db.rpc("lock_device_session"));
  }

  async upsertStaff(input: StaffInput): Promise<Staff> {
    const fullName = input.fullName.trim();
    if (!fullName) throw new RepositoryError("invalid", "El nombre es obligatorio");
    const values = {
      full_name: fullName,
      role: input.role,
      ...(input.weight !== undefined && { hourly_tip_weight: input.weight }),
      ...(input.active !== undefined && { active: input.active }),
    };
    const q = input.id
      ? this.db.from("staff_members").update(values).eq("restaurant_id", this.restaurantId).eq("id", input.id)
      : this.db.from("staff_members").insert({ ...values, restaurant_id: this.restaurantId });
    const row = await this.run(q.select(STAFF_COLUMNS).single<StaffRow>());
    return toStaff(row);
  }

  async setStaffPin(staffId: Id, pin: string): Promise<void> {
    if (!isValidPin(pin)) throw new RepositoryError("invalid", "El PIN debe tener 4 dígitos");
    await this.run(this.db.rpc("set_staff_pin", { p_staff_id: staffId, p_pin: pin }));
  }

  async clock(staffId: Id, action: ClockAction, opts: { at?: IsoDateTime } = {}): Promise<TimeEntry> {
    const row = (await this.run(
      this.db.rpc("clock_staff", { p_staff_id: staffId, p_action: action, ...(opts.at && { p_at: opts.at }) }),
    )) as TimeEntryRow;
    return toTimeEntry(row);
  }

  async clockByPin(pin: string, action: ClockAction): Promise<{ staff: Pick<Staff, "id" | "fullName">; entry: TimeEntry }> {
    if (!isValidPin(pin)) throw new RepositoryError("forbidden", "PIN no válido");
    const row = (await this.run(
      this.db.rpc("clock_staff_by_pin", { p_restaurant_id: this.restaurantId, p_pin: pin, p_action: action }),
    )) as TimeEntryRow & { full_name: string };
    return { staff: { id: row.staff_id, fullName: row.full_name }, entry: toTimeEntry(row) };
  }

  async correctWorkSession(c: SessionCorrection): Promise<void> {
    await this.run(
      this.db.rpc("correct_work_session", {
        p_restaurant_id: this.restaurantId,
        // Los fichajes de Supabase se identifican como `<id de la sesión>:in`.
        p_entry_id: c.sessionId ? c.sessionId.replace(/:in$/, "") : null,
        p_staff_id: c.staffId,
        p_clock_in: c.start,
        p_clock_out: c.end,
        p_break_minutes: c.breakMinutes,
        p_reason: c.reason.trim(),
      }),
    );
  }

  async listTimeEntries(range: { from: IsoDateTime; to: IsoDateTime; staffId?: Id }): Promise<TimeEntry[]> {
    // Sesiones que se solapan con el rango; luego se quedan solo los eventos dentro de él.
    let q = this.db
      .from("time_entries")
      .select(TIME_SESSION_SELECT)
      .eq("restaurant_id", this.restaurantId)
      .lte("clock_in", range.to)
      .or(`clock_out.is.null,clock_out.gte.${range.from}`);
    if (range.staffId) q = q.eq("staff_id", range.staffId);
    const rows = await this.run(q.order("clock_in").returns<TimeSessionRow[]>());
    const from = Date.parse(range.from);
    const to = Date.parse(range.to);
    return sessionsToTimeEntries(rows).filter((e) => {
      const at = Date.parse(e.at);
      return at >= from && at <= to;
    });
  }

  // ─── Cuadrante ─────────────────────────────────────────────────────────────

  async listRotaShifts(range: { from: LocalDate; to: LocalDate }): Promise<RotaShift[]> {
    // Los turnos de madrugada cuentan para el día anterior: margen de un día por cada lado.
    const rows = await this.run(
      this.db
        .from("shifts")
        .select(ROTA_COLUMNS)
        .eq("restaurant_id", this.restaurantId)
        .gte("starts_at", parseLocalDate(addDays(range.from, -1)).toISOString())
        .lt("starts_at", parseLocalDate(addDays(range.to, 2)).toISOString())
        .order("starts_at")
        .returns<RotaShiftRow[]>(),
    );
    return rows.map(toRotaShift).filter((s) => s.date >= range.from && s.date <= range.to);
  }

  async upsertRotaShift(input: RotaShiftInput): Promise<RotaShift> {
    const error = validateRotaShiftInput(input);
    if (error) throw new RepositoryError("invalid", error);
    const sameDay = await this.listRotaShifts({ from: input.date, to: input.date });
    if (sameDay.some((s) => s.staffId === input.staffId && s.slot === input.slot && s.id !== input.id)) {
      throw new RepositoryError("conflict", "Esa persona ya tiene ese turno ese día");
    }
    const { startsAt, endsAt } = slotTimes(input.date, input.slot);
    const values = { staff_id: input.staffId, starts_at: startsAt, ends_at: endsAt, zone_id: input.zoneId ?? null };
    const q = input.id
      ? this.db.from("shifts").update(values).eq("restaurant_id", this.restaurantId).eq("id", input.id)
      : this.db.from("shifts").insert({ ...values, restaurant_id: this.restaurantId });
    return toRotaShift(await this.run(q.select(ROTA_COLUMNS).single<RotaShiftRow>()));
  }

  async deleteRotaShift(shiftId: Id): Promise<void> {
    await this.run(this.db.from("shifts").delete().eq("restaurant_id", this.restaurantId).eq("id", shiftId));
  }

  async requestShiftSwap(input: ShiftSwapRequest): Promise<RotaShift> {
    return toRotaShift(
      await this.run(
        this.db
          .rpc("request_shift_swap", {
            p_restaurant_id: this.restaurantId,
            p_pin: input.pin,
            p_shift_id: input.shiftId,
            p_to_staff_id: input.toStaffId,
            p_note: input.note,
            p_withdraw: input.withdraw ?? false,
          })
          .single<RotaShiftRow>(),
      ),
    );
  }

  async resolveShiftSwap(input: ShiftSwapResolution): Promise<RotaShift> {
    return toRotaShift(
      await this.run(
        this.db
          .rpc("resolve_shift_swap", {
            p_restaurant_id: this.restaurantId,
            p_shift_id: input.shiftId,
            p_approve: input.approve,
            p_to_staff_id: input.toStaffId ?? null,
          })
          .single<RotaShiftRow>(),
      ),
    );
  }

  // ─── Dispositivos y QR ─────────────────────────────────────────────────────

  private linkUrl(token: string): string {
    return `${this.linkBaseUrl}/vincular?token=${encodeURIComponent(token)}`;
  }

  async listDevices(): Promise<BoundDevice[]> {
    const rows = await this.run(
      this.db
        .from("bound_devices")
        .select(BOUND_DEVICE_COLUMNS)
        .eq("restaurant_id", this.restaurantId)
        .order("created_at")
        .returns<BoundDeviceRow[]>(),
    );
    return rows.map(toBoundDevice);
  }

  async revokeDevice(deviceId: Id): Promise<void> {
    await this.run(
      this.db
        .from("bound_devices")
        .update({ revoked_at: new Date().toISOString() })
        .eq("restaurant_id", this.restaurantId)
        .eq("id", deviceId)
        .is("revoked_at", null),
    );
  }

  async listDeviceLinks(opts: { includeInactive?: boolean } = {}): Promise<DeviceLink[]> {
    let q = this.db.from("device_links").select(DEVICE_LINK_COLUMNS).eq("restaurant_id", this.restaurantId);
    if (!opts.includeInactive) q = q.is("revoked_at", null);
    const rows = await this.run(q.order("created_at", { ascending: false }).returns<DeviceLinkRow[]>());
    const links = rows.map(toDeviceLink);
    return opts.includeInactive ? links : links.filter((l) => linkStatus(l) === "active");
  }

  async getPrintedLink(role: DeviceRole): Promise<CreatedDeviceLink | null> {
    const rows = (await this.run(
      this.db.rpc("get_printed_link", { p_restaurant_id: this.restaurantId, p_role: role }),
    )) as { id: string; label: string; token: string; created_at: string; used_at: string | null }[] | null;
    const r = rows?.[0];
    if (!r) return null;
    return {
      link: { id: r.id, label: r.label, role, kind: "printed", expiresAt: null, revokedAt: null, usedAt: r.used_at, createdAt: r.created_at },
      token: r.token,
      url: this.linkUrl(r.token),
    };
  }

  async rotatePrintedLink(role: DeviceRole, opts: { revokeDevices: boolean }): Promise<LinkRotation> {
    const r = await this.run(
      this.db
        .rpc("rotate_printed_link", { p_restaurant_id: this.restaurantId, p_role: role, p_revoke_devices: opts.revokeDevices })
        .single<{ id: string; token: string; created_at: string; revoked_link_ids: string[]; revoked_device_ids: string[] }>(),
    );
    const label = PRINTED_LABEL[role];
    return {
      created: {
        link: { id: r.id, label, role, kind: "printed", expiresAt: null, revokedAt: null, usedAt: null, createdAt: r.created_at },
        token: r.token,
        url: this.linkUrl(r.token),
      },
      revokedLinkIds: r.revoked_link_ids ?? [],
      revokedDeviceIds: r.revoked_device_ids ?? [],
    };
  }

  async createTemporaryLink(input: { role: TemporaryLinkRole; label: string; ttlMinutes: number }): Promise<CreatedDeviceLink> {
    const label = input.label.trim();
    if (!label) throw new RepositoryError("invalid", "Pon un nombre al enlace (p. ej. «Móvil de Lucía»)");
    const created = await this.run(
      this.db
        .rpc("create_temporary_link", {
          p_restaurant_id: this.restaurantId,
          p_role: input.role,
          p_label: label,
          p_ttl_minutes: Math.round(input.ttlMinutes),
        })
        .single<{ id: string; token: string; expires_at: string }>(),
    );
    return {
      link: {
        id: created.id,
        label,
        role: input.role,
        kind: "temporary",
        expiresAt: created.expires_at,
        revokedAt: null,
        usedAt: null,
        createdAt: new Date().toISOString(),
      },
      token: created.token,
      url: this.linkUrl(created.token),
    };
  }

  async revokeDeviceLink(linkId: Id, opts: { revokeDevices?: boolean } = {}): Promise<LinkRevocation> {
    const ids = (await this.run(
      this.db.rpc("revoke_device_link", { p_link_id: linkId, p_revoke_devices: opts.revokeDevices ?? false }),
    )) as string[] | null;
    return { revokedDeviceIds: ids ?? [] };
  }

  async redeemDeviceLink(token: string, deviceLabel: string): Promise<RedeemResult> {
    const { restaurantId, ...result } = await bindDeviceWithToken(this.db, token, deviceLabel);
    if (restaurantId !== null && restaurantId !== this.restaurantId) {
      throw new RepositoryError("conflict", "Este QR es de otro local");
    }
    return result;
  }

  async confirmManagerBinding(requestId: Id, code: string): Promise<BoundDevice> {
    return confirmManagerBinding(this.db, requestId, code);
  }

  async getManagerBindRequest(requestId: Id): Promise<{ request: ManagerBindRequest; device: BoundDevice | null }> {
    return getManagerBindRequest(this.db, requestId);
  }

  async listManagerBindRequests(): Promise<ManagerBindRequest[]> {
    const rows = await this.run(
      this.db
        .from("manager_bind_requests")
        .select(MANAGER_REQUEST_COLUMNS)
        .eq("restaurant_id", this.restaurantId)
        .eq("status", "pending")
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .returns<ManagerBindRequestRow[]>(),
    );
    return rows.map(toManagerBindRequest);
  }

  async decideManagerBindRequest(requestId: Id, approve: boolean): Promise<void> {
    await this.run(this.db.rpc("decide_manager_bind_request", { p_request_id: requestId, p_approve: approve }));
  }

  // ─── Realtime ──────────────────────────────────────────────────────────────

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    if (!this.channel) {
      let channel = this.db.channel(`tf:${this.restaurantId}`);
      for (const [table, entity] of Object.entries(REALTIME_TABLES)) {
        const filter = table === "restaurants" ? `id=eq.${this.restaurantId}` : `restaurant_id=eq.${this.restaurantId}`;
        channel = channel.on("postgres_changes", { event: "*", schema: "public", table, filter }, () =>
          this.listeners.forEach((l) => l(entity)),
        );
      }
      this.channel = channel.subscribe();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.channel) {
        void this.db.removeChannel(this.channel);
        this.channel = null;
      }
    };
  }
}

