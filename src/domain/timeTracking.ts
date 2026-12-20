import type { Id, IsoDateTime, TimeEntry } from "./types";

export type ClockState = "out" | "working" | "paused";

/** Estado de fichaje de un empleado según su última acción. */
export function clockStateOf(entries: readonly TimeEntry[], staffId: Id): ClockState {
  const last = [...entries]
    .filter((e) => e.staffId === staffId)
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1);
  if (!last || last.action === "out") return "out";
  return last.action === "pause" ? "paused" : "working";
}

/** Acciones válidas desde cada estado (evita fichajes incoherentes). */
export const ALLOWED_CLOCK_ACTIONS = {
  out: ["in"],
  working: ["pause", "out"],
  paused: ["resume", "out"],
} as const satisfies Record<ClockState, readonly TimeEntry["action"][]>;

/**
 * Horas trabajadas (sin pausas) por empleado dentro de [from, to].
 * Un tramo abierto (fichado y sin salida) cuenta hasta `to`.
 */
export function workedHoursByStaff(
  entries: readonly TimeEntry[],
  from: IsoDateTime,
  to: IsoDateTime,
): Map<Id, number> {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  const result = new Map<Id, number>();
  const byStaff = new Map<Id, TimeEntry[]>();
  for (const e of entries) {
    const list = byStaff.get(e.staffId) ?? [];
    list.push(e);
    byStaff.set(e.staffId, list);
  }

  for (const [staffId, list] of byStaff) {
    list.sort((a, b) => a.at.localeCompare(b.at));
    let workingSince: number | null = null;
    let totalMs = 0;
    const addSpan = (start: number, end: number) => {
      const s = Math.max(start, fromMs);
      const e = Math.min(end, toMs);
      if (e > s) totalMs += e - s;
    };
    for (const entry of list) {
      const t = Date.parse(entry.at);
      if (entry.action === "in" || entry.action === "resume") {
        if (workingSince === null) workingSince = t;
      } else if (workingSince !== null) {
        addSpan(workingSince, t);
        workingSince = null;
      }
    }
    if (workingSince !== null) addSpan(workingSince, toMs);
    result.set(staffId, totalMs / 3_600_000);
  }
  return result;
}
