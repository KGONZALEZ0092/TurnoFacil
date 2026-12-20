/**
 * Histórico de fichajes: convierte los eventos (entrada, pausa, reanudar, salida) en jornadas
 * con su total, y genera el CSV mensual para la gestoría. Lógica pura.
 */
import type { Id, IsoDateTime, Staff, TimeEntry } from "./types";

export interface WorkSession {
  staffId: Id;
  start: IsoDateTime;
  /** null: sigue trabajando. */
  end: IsoDateTime | null;
  breakMinutes: number;
  /** Minutos trabajados sin pausas (si sigue abierta, hasta `now`). */
  workedMinutes: number;
  pausedNow: boolean;
  correctionReason: string | null;
  entries: TimeEntry[];
}

/** Agrupa los fichajes en jornadas (de una entrada a su salida). */
export function buildWorkSessions(entries: readonly TimeEntry[], now: number = Date.now()): WorkSession[] {
  const sorted = [...entries].sort((a, b) => a.at.localeCompare(b.at));
  const open = new Map<Id, { session: WorkSession; workingSince: number | null; pausedSince: number | null; workedMs: number; breakMs: number }>();
  const done: WorkSession[] = [];

  const close = (staffId: Id, endMs: number | null) => {
    const cur = open.get(staffId);
    if (!cur) return;
    const until = endMs ?? now;
    if (cur.workingSince !== null) cur.workedMs += Math.max(0, until - cur.workingSince);
    if (cur.pausedSince !== null) cur.breakMs += Math.max(0, until - cur.pausedSince);
    cur.session.workedMinutes = Math.round(cur.workedMs / 60_000);
    cur.session.breakMinutes = Math.round(cur.breakMs / 60_000);
    cur.session.pausedNow = endMs === null && cur.pausedSince !== null;
    done.push(cur.session);
    open.delete(staffId);
  };

  for (const e of sorted) {
    const t = Date.parse(e.at);
    let cur = open.get(e.staffId);
    if (e.action === "in") {
      if (cur) close(e.staffId, t); // entrada sin salida anterior: se cierra en la nueva entrada
      const session: WorkSession = {
        staffId: e.staffId, start: e.at, end: null, breakMinutes: 0, workedMinutes: 0, pausedNow: false,
        correctionReason: e.correctionReason, entries: [e],
      };
      open.set(e.staffId, { session, workingSince: t, pausedSince: null, workedMs: 0, breakMs: 0 });
      continue;
    }
    if (!cur) continue; // pausa/salida sin entrada: se ignora
    cur.session.entries.push(e);
    cur.session.correctionReason ??= e.correctionReason;
    if (e.action === "pause" && cur.workingSince !== null) {
      cur.workedMs += t - cur.workingSince;
      cur.workingSince = null;
      cur.pausedSince = t;
    } else if (e.action === "resume" && cur.pausedSince !== null) {
      cur.breakMs += t - cur.pausedSince;
      cur.pausedSince = null;
      cur.workingSince = t;
    } else if (e.action === "out") {
      cur.session.end = e.at;
      close(e.staffId, t);
      cur = undefined;
    }
  }
  for (const staffId of [...open.keys()]) close(staffId, null);
  return done.sort((a, b) => b.start.localeCompare(a.start));
}

export const fmtMinutes = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (iso: IsoDateTime) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};
export const localTime = (iso: IsoDateTime) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const csvCell = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** CSV para la gestoría (separador «;», decimales con coma, como abre Excel en español). */
export function timeSheetCsv(sessions: readonly WorkSession[], staff: readonly Staff[]): string {
  const name = new Map(staff.map((s) => [s.id, s.fullName]));
  const header = ["Fecha", "Empleado", "Entrada", "Salida", "Pausas (min)", "Total (h)", "Corrección"];
  const rows = [...sessions]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((s) => [
      localDate(s.start),
      name.get(s.staffId) ?? "—",
      localTime(s.start),
      s.end ? localTime(s.end) : "sin salida",
      String(s.breakMinutes),
      (s.workedMinutes / 60).toFixed(2).replace(".", ","),
      s.correctionReason ?? "",
    ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(";")).join("\n") + "\n";
}

/** Total de minutos por persona. */
export function minutesByStaff(sessions: readonly WorkSession[]): Map<Id, number> {
  const m = new Map<Id, number>();
  for (const s of sessions) m.set(s.staffId, (m.get(s.staffId) ?? 0) + s.workedMinutes);
  return m;
}

/** Corrección de una jornada por el gerente (o alta de una que no se fichó). */
export interface SessionCorrection {
  /** Id del fichaje de entrada de la jornada (`WorkSession.entries[0].id`); vacío = jornada nueva. */
  sessionId?: Id;
  staffId: Id;
  start: IsoDateTime;
  /** null solo si la jornada sigue abierta (se corrige únicamente la entrada). */
  end: IsoDateTime | null;
  breakMinutes: number;
  reason: string;
}

export const MAX_SESSION_HOURS = 16;
export const MIN_CORRECTION_REASON = 5;

/** Id de la jornada a la que pertenece un fichaje de entrada. */
export const sessionIdOf = (s: WorkSession): Id => s.entries[0].id;

/**
 * Reglas de una corrección (iguales en demo y en servidor): motivo obligatorio, salida después
 * de la entrada, como mucho 16 h, pausas menores que la jornada y sin solaparse con otra jornada.
 */
export function validateSessionCorrection(
  c: SessionCorrection,
  current: WorkSession | null,
  others: readonly WorkSession[],
  now: number,
): string | null {
  if (c.reason.trim().length < MIN_CORRECTION_REASON) return "Escribe el motivo de la corrección";
  const start = Date.parse(c.start);
  const end = c.end === null ? now : Date.parse(c.end);
  if (Number.isNaN(start) || Number.isNaN(end)) return "Horario no válido";
  if (c.end === null && (!current || current.end !== null)) return "Indica la hora de salida";
  if (start > now + 120_000 || end > now + 120_000) return "No se puede fichar en el futuro";
  if (end <= start || end - start > MAX_SESSION_HOURS * 3_600_000) {
    return "Horario no válido (la salida va después de la entrada y como mucho 16 h)";
  }
  if (!Number.isInteger(c.breakMinutes) || c.breakMinutes < 0 || c.breakMinutes * 60_000 >= end - start) {
    return "Las pausas no pueden durar más que la jornada";
  }
  const overlaps = others.some((o) => {
    if (o.staffId !== c.staffId) return false;
    const oStart = Date.parse(o.start);
    const oEnd = o.end === null ? now : Date.parse(o.end);
    return oStart < end && start < oEnd;
  });
  return overlaps ? "Se solapa con otra jornada de esa persona" : null;
}

/** Fecha local + hora "HH:MM" → ISO. */
function localIso(date: string, time: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm).toISOString();
}

/** Salida: si la hora es anterior a la entrada, es del día siguiente (turno que pasa de medianoche). */
export function correctionTimes(date: string, startTime: string, endTime: string | null): { start: string; end: string | null } {
  const start = localIso(date, startTime);
  if (endTime === null) return { start, end: null };
  let end = localIso(date, endTime);
  if (Date.parse(end) <= Date.parse(start)) end = new Date(Date.parse(end) + 86_400_000).toISOString();
  return { start, end };
}
