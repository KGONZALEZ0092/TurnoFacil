/**
 * Reservas y lista de espera. Lógica pura (sin UI ni backend).
 * Una reserva ocupa sus mesas desde `at` durante `durationMin`; la lista de espera son clientes
 * que llegan sin reservar y esperan mesa (kind 'walkin').
 */
import type { FloorElement, Id, IsoDateTime } from "./types";

export type ReservationKind = "booking" | "walkin";
export type ReservationStatus = "booked" | "waiting" | "seated" | "no_show" | "cancelled";

export interface Reservation {
  id: Id;
  kind: ReservationKind;
  name: string;
  phone: string | null;
  partySize: number;
  /** Hora de la reserva (o de llegada, en la lista de espera). */
  at: IsoDateTime;
  durationMin: number;
  tableIds: Id[];
  note: string | null;
  status: ReservationStatus;
  createdAt: IsoDateTime;
  seatedAt: IsoDateTime | null;
}

export interface ReservationInput {
  id?: Id;
  kind: ReservationKind;
  name: string;
  phone?: string | null;
  partySize: number;
  at: IsoDateTime;
  durationMin?: number;
  tableIds?: Id[];
  note?: string | null;
}

export const RESERVATION_LIMITS = { maxParty: 60, nameMax: 60, noteMax: 200, minDuration: 30, maxDuration: 360 } as const;
export const DEFAULT_DURATION_MIN = 90;
/** Minutos de cortesía antes de marcar una reserva como «llega tarde». */
export const LATE_AFTER_MIN = 15;

export const RESERVATION_STATUS_LABEL: Record<ReservationStatus, string> = {
  booked: "Reservada",
  waiting: "Esperando",
  seated: "Sentados",
  no_show: "No vino",
  cancelled: "Cancelada",
};

const isActive = (r: Reservation) => r.status === "booked" || r.status === "waiting";

/** Normaliza y valida. Las reservas no pueden ser de hace más de una hora (sí la lista de espera, que es «ahora»). */
export function validateReservation(
  input: ReservationInput,
  now: number = Date.now(),
): { ok: true; value: Required<Omit<ReservationInput, "id">> & { id?: Id } } | { ok: false; error: string } {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Escribe el nombre" };
  if (name.length > RESERVATION_LIMITS.nameMax) return { ok: false, error: "El nombre es demasiado largo" };
  if (!Number.isInteger(input.partySize) || input.partySize < 1 || input.partySize > RESERVATION_LIMITS.maxParty) {
    return { ok: false, error: "¿Cuántas personas?" };
  }
  const t = Date.parse(input.at);
  if (!Number.isFinite(t)) return { ok: false, error: "Fecha u hora no válida" };
  if (input.kind === "booking" && !input.id && t < now - 3_600_000) return { ok: false, error: "Esa hora ya ha pasado" };
  const durationMin = input.durationMin ?? DEFAULT_DURATION_MIN;
  if (!Number.isInteger(durationMin) || durationMin < RESERVATION_LIMITS.minDuration || durationMin > RESERVATION_LIMITS.maxDuration) {
    return { ok: false, error: "Duración no válida" };
  }
  const phone = input.phone?.replace(/[^\d+ ]/g, "").trim() || null;
  if (phone && phone.replace(/\D/g, "").length < 6) return { ok: false, error: "Teléfono no válido" };
  const note = input.note?.trim() || null;
  if (note && note.length > RESERVATION_LIMITS.noteMax) return { ok: false, error: "La nota es demasiado larga" };
  return {
    ok: true,
    value: { id: input.id, kind: input.kind, name, phone, partySize: input.partySize, at: new Date(t).toISOString(), durationMin, tableIds: [...new Set(input.tableIds ?? [])], note },
  };
}

const overlaps = (a: { at: string; durationMin: number }, b: { at: string; durationMin: number }) => {
  const a0 = Date.parse(a.at), a1 = a0 + a.durationMin * 60_000;
  const b0 = Date.parse(b.at), b1 = b0 + b.durationMin * 60_000;
  return a0 < b1 && b0 < a1;
};

/** Otras reservas activas que se solapan en alguna de las mismas mesas. */
export function reservationConflicts(
  r: Pick<Reservation, "at" | "durationMin" | "tableIds"> & { id?: Id },
  others: readonly Reservation[],
): Reservation[] {
  return others.filter(
    (o) => o.id !== r.id && o.kind === "booking" && isActive(o) && o.tableIds.some((t) => r.tableIds.includes(t)) && overlaps(r, o),
  );
}

/** Mesas que valen para el grupo (por sillas) y están libres a esa hora, de la más ajustada a la más grande. */
export function suggestTables(
  partySize: number,
  at: IsoDateTime,
  durationMin: number,
  tables: readonly FloorElement[],
  reservations: readonly Reservation[],
  opts: { now?: number; excludeId?: Id } = {},
): FloorElement[] {
  const now = opts.now ?? Date.now();
  const soon = Math.abs(Date.parse(at) - now) < 30 * 60_000;
  return tables
    .filter((t) => ["square", "rect", "circle", "bar"].includes(t.shape) && t.seats >= partySize)
    .filter((t) => !soon || t.status === "free")
    .filter((t) => reservationConflicts({ id: opts.excludeId, at, durationMin, tableIds: [t.id] }, reservations).length === 0)
    .sort((a, b) => a.seats - b.seats || a.label.localeCompare(b.label, "es", { numeric: true }));
}

/** Reserva activa más próxima de cada mesa (para el plano), dentro de la ventana. */
export function nextBookingByTable(reservations: readonly Reservation[], now: number = Date.now(), windowMin = 120): Map<Id, Reservation> {
  const out = new Map<Id, Reservation>();
  for (const r of reservations) {
    if (r.kind !== "booking" || r.status !== "booked") continue;
    const t = Date.parse(r.at);
    if (t < now - LATE_AFTER_MIN * 4 * 60_000 || t > now + windowMin * 60_000) continue;
    for (const id of r.tableIds) {
      const cur = out.get(id);
      if (!cur || Date.parse(cur.at) > t) out.set(id, r);
    }
  }
  return out;
}

export const isLate = (r: Reservation, now: number = Date.now()) =>
  r.kind === "booking" && r.status === "booked" && now > Date.parse(r.at) + LATE_AFTER_MIN * 60_000;

/** Orden de la lista del día: primero las activas por hora; luego sentadas y el resto. */
export function sortReservations(rs: readonly Reservation[]): Reservation[] {
  const rank = (r: Reservation) => (isActive(r) ? 0 : r.status === "seated" ? 1 : 2);
  return [...rs].sort((a, b) => rank(a) - rank(b) || a.at.localeCompare(b.at));
}

/** Minutos que lleva esperando alguien de la lista de espera. */
export const waitingMinutes = (r: Reservation, now: number = Date.now()) => Math.max(0, Math.floor((now - Date.parse(r.createdAt)) / 60_000));
