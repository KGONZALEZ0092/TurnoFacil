import { useState } from "react";
import { Clock, X } from "lucide-react";
import { ALLOWED_CLOCK_ACTIONS, clockStateOf, type ClockAction, type Staff, type TimeEntry } from "../../domain";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";
import { CLOCK_ACTION_LABEL, bigBtn, hhmm } from "./ui";

const ACTION_TONE: Record<ClockAction, "primary" | "warn" | "neutral" | "danger"> = { in: "primary", pause: "warn", resume: "primary", out: "danger" };
const ACTION_TEXT: Record<ClockAction, string> = { in: "Fichar entrada", pause: "Empezar pausa", resume: "Volver de la pausa", out: "Fichar salida" };

/** Fichaje propio de quien tiene la sesión: entrada, pausa y salida con botones grandes. */
export function ClockButton({ staff, onToast }: { staff: Staff; onToast: (msg: string) => void }) {
  const repo = useRepository();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: entries } = useRepoQuery(
    ["time_entries"],
    (r) => r.listTimeEntries({ from: new Date(Date.now() - 48 * 3_600_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString(), staffId: staff.id }),
    [] as TimeEntry[],
    [staff.id],
  );
  const state = clockStateOf(entries, staff.id);
  const last = entries.at(-1);

  const act = async (action: ClockAction) => {
    setBusy(true);
    try {
      const e = await repo.clock(staff.id, action);
      onToast(`${CLOCK_ACTION_LABEL[action]} · ${staff.fullName} · ${hhmm(e.at)}`);
      setOpen(false);
    } catch (err) {
      onToast(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const chipTone =
    state === "working"
      ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200"
      : state === "paused"
        ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
        : "border-slate-300 bg-white text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold ${chipTone}`}
        data-testid="clock-button"
      >
        <Clock className="h-4 w-4" />
        {state === "working" ? "Trabajando" : state === "paused" ? "En pausa" : "Fichar"}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center" onClick={() => setOpen(false)}>
          <div className="w-full max-w-sm rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Fichaje">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="text-lg font-extrabold">{staff.fullName}</p>
                <p className="text-sm text-slate-500">
                  {state === "out" ? "Ahora mismo: fuera" : state === "paused" ? "Ahora mismo: en pausa" : "Ahora mismo: trabajando"}
                  {last && ` · último fichaje ${CLOCK_ACTION_LABEL[last.action].toLowerCase()} a las ${hhmm(last.at)}`}
                </p>
              </div>
              <button type="button" className={bigBtn()} onClick={() => setOpen(false)} aria-label="Cerrar">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              {ALLOWED_CLOCK_ACTIONS[state].map((a) => (
                <button key={a} type="button" disabled={busy} onClick={() => act(a)} className={`${bigBtn(ACTION_TONE[a])} min-h-16 w-full text-lg`}>
                  {ACTION_TEXT[a]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
