import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Copy, X } from "lucide-react";
import { SHIFT_SLOTS, addDays, parseLocalDate, rotaGrid, toLocalDate, weekDays, weekStart, type LocalDate, type RotaShift, type ShiftSlot, type Staff } from "../../domain";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";
import { SwapRequests } from "./SwapRequests";
import { ROLE_LABEL, bigBtn, card } from "./ui";

export const SLOT_TONE: Record<ShiftSlot, string> = {
  morning: "bg-amber-200 text-amber-950 dark:bg-amber-500/80 dark:text-slate-950",
  afternoon: "bg-sky-200 text-sky-950 dark:bg-sky-500/80 dark:text-slate-950",
  night: "bg-indigo-300 text-indigo-950 dark:bg-indigo-500/90 dark:text-white",
};
const DAY_NAMES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const dayNum = (d: LocalDate) => parseLocalDate(d).getDate();

/** Cuadrante semanal en tabla: personas × días; se toca una casilla para poner o quitar turnos. */
export function RotaTab({ staff, onToast }: { staff: Staff[]; onToast: (msg: string) => void }) {
  const repo = useRepository();
  const today = toLocalDate(new Date());
  const [monday, setMonday] = useState(() => weekStart(today));
  const days = weekDays(monday);
  const { data: shifts } = useRepoQuery(["rota"], (r) => r.listRotaShifts({ from: monday, to: addDays(monday, 6) }), [] as RotaShift[], [monday]);
  const grid = useMemo(() => rotaGrid(shifts), [shifts]);
  const [cell, setCell] = useState<{ staff: Staff; date: LocalDate } | null>(null);
  const [busy, setBusy] = useState(false);
  const people = staff.filter((s) => s.active);

  const cellShifts = cell ? grid.get(cell.staff.id)?.get(cell.date) ?? [] : [];

  const toggle = async (slot: ShiftSlot) => {
    if (!cell || busy) return;
    setBusy(true);
    try {
      const existing = cellShifts.find((s) => s.slot === slot);
      if (existing) await repo.deleteRotaShift(existing.id);
      else await repo.upsertRotaShift({ staffId: cell.staff.id, date: cell.date, slot });
    } catch (err) {
      onToast(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const copyPreviousWeek = async () => {
    setBusy(true);
    try {
      const prev = await repo.listRotaShifts({ from: addDays(monday, -7), to: addDays(monday, -1) });
      const taken = new Set(shifts.map((s) => `${s.staffId}|${s.date}|${s.slot}`));
      let added = 0;
      for (const s of prev) {
        const date = addDays(s.date, 7);
        if (taken.has(`${s.staffId}|${date}|${s.slot}`)) continue;
        await repo.upsertRotaShift({ staffId: s.staffId, date, slot: s.slot, zoneId: s.zoneId });
        added++;
      }
      onToast(added ? `Copiados ${added} turnos de la semana anterior` : "No había turnos nuevos que copiar");
    } catch (err) {
      onToast(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const perDay = days.map((d) => shifts.filter((s) => s.date === d).length);

  return (
    <div className="space-y-4">
      <SwapRequests staff={staff} onToast={onToast} />
      <div className={`${card} flex flex-wrap items-center gap-2`}>
        <button type="button" className={bigBtn()} onClick={() => setMonday(addDays(monday, -7))} aria-label="Semana anterior">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="min-w-[10rem] flex-1 text-center">
          <p className="text-base font-extrabold" data-testid="rota-week">
            Semana del {dayNum(monday)}/{parseLocalDate(monday).getMonth() + 1} al {dayNum(days[6])}/{parseLocalDate(days[6]).getMonth() + 1}
          </p>
          {monday !== weekStart(today) && (
            <button type="button" className="text-xs font-bold text-emerald-700 underline dark:text-emerald-400" onClick={() => setMonday(weekStart(today))}>
              Ir a esta semana
            </button>
          )}
        </div>
        <button type="button" className={bigBtn()} onClick={() => setMonday(addDays(monday, 7))} aria-label="Semana siguiente">
          <ChevronRight className="h-5 w-5" />
        </button>
        <button type="button" className={bigBtn()} onClick={copyPreviousWeek} disabled={busy}>
          <Copy className="h-4 w-4" /> Copiar semana anterior
        </button>
      </div>

      <div className="flex flex-wrap gap-2 text-xs font-bold">
        {SHIFT_SLOTS.map((s) => (
          <span key={s.id} className={`rounded-lg px-2 py-1 ${SLOT_TONE[s.id]}`}>
            {s.short} · {s.label} {s.start}–{s.end}
          </span>
        ))}
      </div>

      <div className={`${card} overflow-x-auto p-0`}>
        <table className="w-full min-w-[44rem] border-collapse text-sm" data-testid="rota-table">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/60">
              <th className="sticky left-0 z-10 bg-slate-50 px-3 py-3 text-left text-xs uppercase text-slate-500 dark:bg-slate-800">Persona</th>
              {days.map((d, i) => (
                <th key={d} className={`px-1 py-3 text-center ${d === today ? "text-emerald-700 dark:text-emerald-400" : ""}`}>
                  <p className="text-xs uppercase">{DAY_NAMES[i]}</p>
                  <p className="text-lg font-extrabold leading-none">{dayNum(d)}</p>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {people.map((p) => (
              <tr key={p.id}>
                <th className="sticky left-0 z-10 bg-white px-3 py-2 text-left dark:bg-slate-900">
                  <p className="max-w-[9rem] truncate text-sm font-extrabold">{p.fullName}</p>
                  <p className="text-xs font-normal text-slate-500">{ROLE_LABEL[p.role]}</p>
                </th>
                {days.map((d) => {
                  const list = grid.get(p.id)?.get(d) ?? [];
                  return (
                    <td key={d} className={`p-1 ${d === today ? "bg-emerald-50/60 dark:bg-emerald-950/30" : ""}`}>
                      <button
                        type="button"
                        onClick={() => setCell({ staff: p, date: d })}
                        className="flex min-h-14 w-full flex-wrap items-center justify-center gap-1 rounded-xl border border-dashed border-slate-200 p-1 hover:border-emerald-400 dark:border-slate-700"
                        aria-label={`Turnos de ${p.fullName} el ${d}`}
                        data-testid={`rota-cell-${p.id}-${d}`}
                      >
                        {list.length === 0 ? (
                          <span className="text-lg text-slate-300 dark:text-slate-600">+</span>
                        ) : (
                          list.map((s) => (
                            <span
                              key={s.id}
                              className={`flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-sm font-extrabold ${SLOT_TONE[s.slot]} ${s.swap ? "ring-2 ring-amber-500 ring-offset-1" : ""}`}
                              title={s.swap ? "Ha pedido cambio" : undefined}
                            >
                              {SHIFT_SLOTS.find((x) => x.id === s.slot)?.short}
                              {s.swap && " ⇄"}
                            </span>
                          ))
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="bg-slate-50 text-center text-xs font-bold text-slate-500 dark:bg-slate-800/60">
              <th className="sticky left-0 bg-slate-50 px-3 py-2 text-left dark:bg-slate-800">Turnos</th>
              {perDay.map((n, i) => (
                <td key={days[i]} className="py-2">
                  {n}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {cell && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center" onClick={() => setCell(null)}>
          <div className="w-full max-w-sm rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()} role="dialog">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <p className="text-lg font-extrabold">{cell.staff.fullName}</p>
                <p className="text-sm text-slate-500">
                  {DAY_NAMES[(parseLocalDate(cell.date).getDay() + 6) % 7]} {dayNum(cell.date)}/{parseLocalDate(cell.date).getMonth() + 1}
                </p>
              </div>
              <button type="button" className={bigBtn()} onClick={() => setCell(null)} aria-label="Cerrar">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-2 text-sm text-slate-500">Toca un turno para ponerlo o quitarlo.</p>
            <div className="space-y-2">
              {SHIFT_SLOTS.map((s) => {
                const on = cellShifts.some((x) => x.slot === s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={busy}
                    onClick={() => toggle(s.id)}
                    aria-pressed={on}
                    className={`flex min-h-14 w-full items-center justify-between rounded-2xl border-2 px-4 text-base font-extrabold transition ${
                      on ? `${SLOT_TONE[s.id]} border-transparent` : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                    }`}
                  >
                    <span>
                      {s.label} <span className="text-sm font-bold opacity-70">{s.start}–{s.end}</span>
                    </span>
                    <span>{on ? "✓ Asignado" : "Añadir"}</span>
                  </button>
                );
              })}
            </div>
            <button type="button" className={`${bigBtn("primary")} mt-4 w-full`} onClick={() => setCell(null)}>
              Listo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
