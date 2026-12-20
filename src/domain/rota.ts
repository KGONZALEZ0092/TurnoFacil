/**
 * Cuadrante semanal: quién trabaja qué día y en qué turno. Lógica pura (fechas locales del local).
 */
import type { Id, IsoDateTime } from "./types";

export type ShiftSlot = "morning" | "afternoon" | "night";

export const SHIFT_SLOTS: readonly { id: ShiftSlot; label: string; short: string; start: string; end: string }[] = [
  { id: "morning", label: "Mañana", short: "M", start: "08:00", end: "16:00" },
  { id: "afternoon", label: "Tarde", short: "T", start: "16:00", end: "00:00" },
  { id: "night", label: "Noche", short: "N", start: "20:00", end: "03:00" },
];

/** Día del calendario en formato AAAA-MM-DD (hora local). */
export type LocalDate = string;

export interface RotaShift {
  id: Id;
  staffId: Id;
  date: LocalDate;
  slot: ShiftSlot;
  startsAt: IsoDateTime;
  endsAt: IsoDateTime;
  zoneId: Id | null;
  /** Solicitud de cambio pendiente (la pide quien tiene el turno; la aprueba el gerente). */
  swap: ShiftSwap | null;
}

export interface ShiftSwap {
  /** Compañero propuesto; null = cualquiera (decide el gerente). */
  toStaffId: Id | null;
  note: string;
  requestedAt: IsoDateTime;
}

export interface ShiftSwapRequest {
  /** PIN de quien tiene el turno: lo comprueba el servidor. */
  pin: string;
  shiftId: Id;
  toStaffId: Id | null;
  note: string;
  /** true = retirar la solicitud. */
  withdraw?: boolean;
}

export interface ShiftSwapResolution {
  shiftId: Id;
  approve: boolean;
  /** Obligatorio al aprobar: quién se queda el turno. */
  toStaffId?: Id | null;
}

export const MAX_SWAP_NOTE = 200;

export interface RotaShiftInput {
  id?: Id;
  staffId: Id;
  date: LocalDate;
  slot: ShiftSlot;
  zoneId?: Id | null;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function toLocalDate(d: Date): LocalDate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseLocalDate(date: LocalDate): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const d = parseLocalDate(date);
  d.setDate(d.getDate() + days);
  return toLocalDate(d);
}

/** Lunes de la semana de esa fecha. */
export function weekStart(date: LocalDate): LocalDate {
  const d = parseLocalDate(date);
  const dow = (d.getDay() + 6) % 7; // lunes = 0
  return addDays(date, -dow);
}

/** Los 7 días (lunes–domingo) de la semana que empieza en `monday`. */
export function weekDays(monday: LocalDate): LocalDate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Hora de inicio y fin de un turno en un día (el fin puede caer al día siguiente). */
export function slotTimes(date: LocalDate, slot: ShiftSlot): { startsAt: IsoDateTime; endsAt: IsoDateTime } {
  const def = SHIFT_SLOTS.find((s) => s.id === slot)!;
  const at = (day: LocalDate, hhmm: string) => {
    const d = parseLocalDate(day);
    const [h, m] = hhmm.split(":").map(Number);
    d.setHours(h, m, 0, 0);
    return d;
  };
  const start = at(date, def.start);
  let end = at(date, def.end);
  if (end <= start) end = at(addDays(date, 1), def.end);
  return { startsAt: start.toISOString(), endsAt: end.toISOString() };
}

/** Turno al que corresponde una hora de inicio (para turnos guardados con horas). */
export function slotOf(startsAt: IsoDateTime): ShiftSlot {
  const h = new Date(startsAt).getHours();
  if (h >= 5 && h < 14) return "morning";
  if (h >= 14 && h < 19) return "afternoon";
  return "night";
}

/** Día del cuadrante de un turno: los de madrugada (antes de las 5) cuentan para el día anterior. */
export function shiftDate(startsAt: IsoDateTime): LocalDate {
  const d = new Date(startsAt);
  if (d.getHours() < 5) d.setDate(d.getDate() - 1);
  return toLocalDate(d);
}

export function buildRotaShift(input: RotaShiftInput, id: Id): RotaShift {
  return { id, staffId: input.staffId, date: input.date, slot: input.slot, zoneId: input.zoneId ?? null, ...slotTimes(input.date, input.slot), swap: null };
}

/** Se puede pedir cambio de un turno propio que aún no ha empezado, a otra persona. */
export function validateSwapRequest(shift: RotaShift, staffId: Id, toStaffId: Id | null, note: string, now: number): string | null {
  if (shift.staffId !== staffId) return "Ese turno no es tuyo";
  if (Date.parse(shift.startsAt) <= now) return "Ese turno ya ha empezado";
  if (toStaffId === staffId) return "Elige a otra persona";
  if (note.trim().length > MAX_SWAP_NOTE) return `La nota es demasiado larga (máx. ${MAX_SWAP_NOTE})`;
  return null;
}

/** Al aprobar: el compañero no puede tener ya ese mismo turno ese día. */
export function validateSwapApproval(shift: RotaShift, toStaffId: Id | null | undefined, sameDay: readonly RotaShift[]): string | null {
  if (!shift.swap) return "Ese turno no tiene ningún cambio pedido";
  if (!toStaffId) return "Elige quién se queda el turno";
  if (toStaffId === shift.staffId) return "Elige a otra persona";
  if (sameDay.some((s) => s.id !== shift.id && s.staffId === toStaffId && s.date === shift.date && s.slot === shift.slot)) {
    return "Esa persona ya tiene ese turno ese día";
  }
  return null;
}

export function validateRotaShiftInput(input: RotaShiftInput): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(parseLocalDate(input.date).getTime())) return "Fecha no válida";
  if (!SHIFT_SLOTS.some((s) => s.id === input.slot)) return "Turno no válido";
  if (!input.staffId) return "Elige a una persona";
  return null;
}

/** Celdas del cuadrante: persona → día → turnos. */
export function rotaGrid(shifts: readonly RotaShift[]): Map<Id, Map<LocalDate, RotaShift[]>> {
  const grid = new Map<Id, Map<LocalDate, RotaShift[]>>();
  for (const s of shifts) {
    const row = grid.get(s.staffId) ?? new Map<LocalDate, RotaShift[]>();
    const cell = row.get(s.date) ?? [];
    cell.push(s);
    cell.sort((a, b) => SHIFT_SLOTS.findIndex((x) => x.id === a.slot) - SHIFT_SLOTS.findIndex((x) => x.id === b.slot));
    row.set(s.date, cell);
    grid.set(s.staffId, row);
  }
  return grid;
}
