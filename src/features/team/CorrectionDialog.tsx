import { useState } from "react";
import { X } from "lucide-react";
import { correctionTimes, MIN_CORRECTION_REASON, sessionIdOf, toLocalDate, type Staff, type WorkSession } from "../../domain";
import { repoErrorMessage, useRepository } from "../../repositories/react";
import { bigBtn, hhmm } from "./ui";

const input = "min-h-12 w-full rounded-2xl border border-slate-200 px-3 text-base dark:border-slate-700 dark:bg-slate-800";

/**
 * Corregir una jornada (o añadir una que no se fichó). El motivo es obligatorio y queda guardado
 * junto a los valores anteriores: es lo que pide la gestoría.
 */
export function CorrectionDialog({
  session,
  staff,
  onClose,
  onToast,
}: {
  /** null = jornada nueva. */
  session: WorkSession | null;
  staff: Staff[];
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const repo = useRepository();
  const open = session !== null && session.end === null;
  const [staffId, setStaffId] = useState(session?.staffId ?? staff.find((s) => s.active)?.id ?? "");
  const [date, setDate] = useState(session ? toLocalDate(new Date(session.start)) : toLocalDate(new Date(Date.now() - 86_400_000)));
  const [startTime, setStartTime] = useState(session ? hhmm(session.start) : "09:00");
  const [endTime, setEndTime] = useState(session?.end ? hhmm(session.end) : "17:00");
  const [breakMinutes, setBreakMinutes] = useState(String(session?.breakMinutes ?? 0));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const person = staff.find((s) => s.id === staffId);

  const save = async () => {
    const pauses = Number(breakMinutes || "0");
    if (!Number.isInteger(pauses) || pauses < 0) return setError("Las pausas van en minutos");
    if (reason.trim().length < MIN_CORRECTION_REASON) return setError("Escribe el motivo (lo verá la gestoría)");
    const { start, end } = correctionTimes(date, startTime, open ? null : endTime);
    setBusy(true);
    setError(null);
    try {
      await repo.correctWorkSession({
        sessionId: session ? sessionIdOf(session) : undefined,
        staffId,
        start,
        end,
        breakMinutes: open ? session!.breakMinutes : pauses,
        reason,
      });
      onToast(session ? `Jornada de ${person?.fullName ?? ""} corregida` : `Jornada añadida a ${person?.fullName ?? ""}`);
      onClose();
    } catch (err) {
      setError(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center" onClick={onClose}>
      <div
        className="max-h-[95vh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={session ? "Corregir jornada" : "Añadir jornada"}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-extrabold">{session ? "Corregir jornada" : "Añadir jornada sin fichar"}</h3>
            {session && (
              <p className="text-sm text-slate-500">
                Fichado: {hhmm(session.start)} – {session.end ? hhmm(session.end) : "sigue trabajando"} · pausas {session.breakMinutes} min
              </p>
            )}
          </div>
          <button type="button" className={bigBtn()} onClick={onClose} aria-label="Cerrar">
            <X className="h-5 w-5" />
          </button>
        </div>

        {!session && (
          <label className="block text-sm font-bold">
            Persona
            <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className={`${input} mt-1`}>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block text-sm font-bold">
          Día
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${input} mt-1`} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-bold">
            Entrada
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={`${input} mt-1`} aria-label="Hora de entrada" />
          </label>
          <label className="block text-sm font-bold">
            Salida
            {open ? (
              <p className="mt-1 flex min-h-12 items-center text-sm font-normal text-slate-500">Sigue trabajando</p>
            ) : (
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={`${input} mt-1`} aria-label="Hora de salida" />
            )}
          </label>
        </div>
        {!open && (
          <label className="block text-sm font-bold">
            Pausas (minutos en total)
            <input inputMode="numeric" value={breakMinutes} onChange={(e) => setBreakMinutes(e.target.value.replace(/\D/g, ""))} className={`${input} mt-1`} aria-label="Minutos de pausa" />
          </label>
        )}
        <p className="text-xs text-slate-500">Si la salida es antes que la entrada, cuenta como el día siguiente (turno de noche).</p>
        <label className="block text-sm font-bold">
          Motivo (obligatorio, lo verá la gestoría)
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder="p. ej. Se olvidó de fichar la salida"
            className="mt-1 w-full rounded-2xl border border-slate-200 p-3 text-base dark:border-slate-700 dark:bg-slate-800"
            aria-label="Motivo"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm font-bold text-rose-600">
            {error}
          </p>
        )}
        <button type="button" className={`${bigBtn("primary")} min-h-14 w-full text-base`} disabled={busy} onClick={save}>
          {session ? "Guardar corrección" : "Añadir jornada"}
        </button>
      </div>
    </div>
  );
}
