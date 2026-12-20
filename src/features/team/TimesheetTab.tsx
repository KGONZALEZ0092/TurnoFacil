import { useMemo, useState } from "react";
import { Download, Pencil, Plus } from "lucide-react";
import { CorrectionDialog } from "./CorrectionDialog";
import { addDays, buildWorkSessions, fmtMinutes, minutesByStaff, parseLocalDate, timeSheetCsv, toLocalDate, weekStart, type Staff, type TimeEntry, type WorkSession } from "../../domain";
import { useRepoQuery } from "../../repositories/react";
import { bigBtn, card, downloadCsv, hhmm, shortDate, tabBtn } from "./ui";

type Preset = "thisWeek" | "lastWeek" | "thisMonth" | "lastMonth";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "thisWeek", label: "Esta semana" },
  { id: "lastWeek", label: "Semana pasada" },
  { id: "thisMonth", label: "Este mes" },
  { id: "lastMonth", label: "Mes pasado" },
];

/** Días [from, to] (ambos incluidos) de cada atajo. */
export function presetRange(preset: Preset, today: string): { from: string; to: string } {
  const monday = weekStart(today);
  const d = parseLocalDate(today);
  const monthStart = (y: number, m: number) => toLocalDate(new Date(y, m, 1));
  switch (preset) {
    case "thisWeek":
      return { from: monday, to: addDays(monday, 6) };
    case "lastWeek":
      return { from: addDays(monday, -7), to: addDays(monday, -1) };
    case "thisMonth":
      return { from: monthStart(d.getFullYear(), d.getMonth()), to: addDays(monthStart(d.getFullYear(), d.getMonth() + 1), -1) };
    case "lastMonth":
      return { from: monthStart(d.getFullYear(), d.getMonth() - 1), to: addDays(monthStart(d.getFullYear(), d.getMonth()), -1) };
  }
}

/** Histórico de fichajes por jornada, con totales por persona y CSV para la gestoría. */
export function TimesheetTab({ staff, onToast }: { staff: Staff[]; onToast: (msg: string) => void }) {
  const [editing, setEditing] = useState<WorkSession | "new" | null>(null);
  const [preset, setPreset] = useState<Preset>("thisWeek");
  const [staffId, setStaffId] = useState<string>("all");
  const range = presetRange(preset, toLocalDate(new Date()));

  const { data: entries, loading } = useRepoQuery(
    ["time_entries"],
    (r) =>
      r.listTimeEntries({
        from: parseLocalDate(range.from).toISOString(),
        // +1 día y 6 h: incluye las salidas de madrugada del último día.
        to: new Date(parseLocalDate(addDays(range.to, 1)).getTime() + 6 * 3_600_000).toISOString(),
      }),
    [] as TimeEntry[],
    [range.from, range.to],
  );

  const sessions = useMemo(() => {
    const fromMs = parseLocalDate(range.from).getTime();
    const toMs = parseLocalDate(addDays(range.to, 1)).getTime();
    return buildWorkSessions(entries).filter((s) => {
      const t = Date.parse(s.start);
      return t >= fromMs && t < toMs && (staffId === "all" || s.staffId === staffId);
    });
  }, [entries, range.from, range.to, staffId]);
  const totals = useMemo(() => minutesByStaff(sessions), [sessions]);
  const name = new Map(staff.map((s) => [s.id, s.fullName]));

  return (
    <div className="space-y-4">
      <div className={`${card} space-y-3`}>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className={tabBtn(preset === p.id)} onClick={() => setPreset(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={staffId}
            onChange={(e) => setStaffId(e.target.value)}
            className="min-h-12 flex-1 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
            aria-label="Persona"
          >
            <option value="all">Todo el equipo</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={bigBtn("neutral")}
            disabled={sessions.length === 0}
            onClick={() => downloadCsv(`fichajes_${range.from}_${range.to}.csv`, timeSheetCsv(sessions, staff))}
          >
            <Download className="h-4 w-4" /> CSV gestoría
          </button>
          <button type="button" className={bigBtn()} onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Añadir jornada
          </button>
        </div>
        <p className="text-xs text-slate-500">
          Del {shortDate(parseLocalDate(range.from).toISOString())} al {shortDate(parseLocalDate(range.to).toISOString())}
        </p>
      </div>

      {totals.size > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" data-testid="timesheet-totals">
          {[...totals].map(([id, min]) => (
            <div key={id} className={card}>
              <p className="truncate text-xs font-bold text-slate-500">{name.get(id) ?? "—"}</p>
              <p className="text-lg font-extrabold">{fmtMinutes(min)}</p>
            </div>
          ))}
        </div>
      )}

      <div className={`${card} overflow-x-auto p-0`}>
        {loading ? (
          <p className="p-4 text-sm text-slate-500">Cargando…</p>
        ) : sessions.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No hay fichajes en estas fechas.</p>
        ) : (
          <table className="w-full min-w-[40rem] text-left text-sm" data-testid="timesheet">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800/60">
              <tr>
                <th className="px-4 py-3">Día</th>
                <th className="px-4 py-3">Persona</th>
                <th className="px-4 py-3">Entrada</th>
                <th className="px-4 py-3">Salida</th>
                <th className="px-4 py-3">Pausas</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-2 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sessions.map((s) => (
                <tr key={s.entries[0].id} className="align-top">
                  <td className="px-4 py-3 font-bold">{shortDate(s.start)}</td>
                  <td className="px-4 py-3 font-bold">
                    {name.get(s.staffId) ?? "—"}
                    {s.correctionReason && <p className="text-xs font-normal text-amber-700 dark:text-amber-400">Corregido: {s.correctionReason}</p>}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{hhmm(s.start)}</td>
                  <td className="px-4 py-3 tabular-nums">
                    {s.end ? hhmm(s.end) : <span className="font-bold text-emerald-700 dark:text-emerald-400">{s.pausedNow ? "en pausa" : "trabajando"}</span>}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{s.breakMinutes} min</td>
                  <td className="px-4 py-3 font-extrabold tabular-nums">{fmtMinutes(s.workedMinutes)}</td>
                  <td className="px-2 py-1.5">
                    <button type="button" className={bigBtn()} onClick={() => setEditing(s)} aria-label={`Corregir jornada de ${name.get(s.staffId) ?? ""}`}>
                      <Pencil className="h-4 w-4" /> <span className="hidden sm:inline">Corregir</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {editing && (
        <CorrectionDialog session={editing === "new" ? null : editing} staff={staff} onClose={() => setEditing(null)} onToast={onToast} />
      )}
    </div>
  );
}
