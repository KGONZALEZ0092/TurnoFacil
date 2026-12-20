import { useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { addDays, toLocalDate, type RotaShift, type Staff } from "../../domain";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";
import { dayLabel, slotLabel } from "./KioskShifts";
import { bigBtn, card } from "./ui";

/**
 * Equipo › Cuadrante: solicitudes de cambio de turno pendientes (próximos 60 días).
 * El gerente elige quién se queda el turno (por defecto, el compañero propuesto) y aprueba o rechaza.
 */
export function SwapRequests({ staff, onToast }: { staff: Staff[]; onToast: (msg: string) => void }) {
  const repo = useRepository();
  const today = toLocalDate(new Date());
  const { data: shifts } = useRepoQuery(["rota"], (r) => r.listRotaShifts({ from: today, to: addDays(today, 60) }), [] as RotaShift[], [today]);
  const pending = shifts.filter((s) => s.swap);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const name = (id: string | null) => staff.find((s) => s.id === id)?.fullName ?? "—";

  if (pending.length === 0) return null;

  const resolve = async (shift: RotaShift, approve: boolean) => {
    const toStaffId = picked[shift.id] ?? shift.swap?.toStaffId ?? "";
    setBusy(true);
    try {
      await repo.resolveShiftSwap({ shiftId: shift.id, approve, toStaffId: approve ? toStaffId || null : null });
      onToast(approve ? `Turno del ${dayLabel(shift.date)} pasa a ${name(toStaffId)}` : `Cambio rechazado · ${name(shift.staffId)} mantiene su turno`);
    } catch (err) {
      onToast(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${card} space-y-3 border-2 border-amber-300 dark:border-amber-700`} data-testid="swap-requests">
      <h3 className="flex items-center gap-2 text-base font-extrabold">
        <ArrowRightLeft className="h-5 w-5 text-amber-600" /> Cambios de turno pedidos ({pending.length})
      </h3>
      {pending.map((s) => {
        const toStaffId = picked[s.id] ?? s.swap?.toStaffId ?? "";
        return (
          <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 p-3 dark:bg-amber-950/30" data-testid="swap-request">
            <div className="min-w-[12rem] flex-1">
              <p className="font-extrabold">
                {name(s.staffId)} · {dayLabel(s.date)}
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {slotLabel(s)} · pide cambio con {s.swap?.toStaffId ? name(s.swap.toStaffId) : "cualquiera"}
              </p>
              {s.swap?.note && <p className="text-sm italic text-slate-600 dark:text-slate-300">«{s.swap.note}»</p>}
            </div>
            <label className="text-sm font-bold">
              <span className="sr-only">Quién se queda el turno</span>
              <select
                value={toStaffId}
                onChange={(e) => setPicked((p) => ({ ...p, [s.id]: e.target.value }))}
                className="min-h-12 rounded-2xl border border-slate-200 px-3 text-base dark:border-slate-700 dark:bg-slate-800"
                aria-label={`Quién se queda el turno de ${name(s.staffId)}`}
              >
                <option value="">Elige quién lo hace…</option>
                {staff
                  .filter((p) => p.active && p.id !== s.staffId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName}
                    </option>
                  ))}
              </select>
            </label>
            <button type="button" className={bigBtn("primary")} disabled={busy || !toStaffId} onClick={() => void resolve(s, true)}>
              Aprobar
            </button>
            <button type="button" className={bigBtn()} disabled={busy} onClick={() => void resolve(s, false)}>
              Rechazar
            </button>
          </div>
        );
      })}
    </section>
  );
}
