import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { SHIFT_SLOTS, addDays, parseLocalDate, toLocalDate, type RotaShift, type Staff } from "../../domain";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";

const DAY_NAMES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
export const dayLabel = (date: string) => {
  const d = parseLocalDate(date);
  return `${DAY_NAMES[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
};
export const slotLabel = (s: RotaShift) => {
  const slot = SHIFT_SLOTS.find((x) => x.id === s.slot);
  return slot ? `${slot.label} ${slot.start}–${slot.end}` : s.slot;
};

/**
 * Kiosco › Mis turnos: los próximos 14 días de quien ha tecleado el PIN, con «Pedir cambio»
 * (a un compañero o a cualquiera) y «Retirar». El gerente lo aprueba en Equipo › Cuadrante.
 */
export function KioskShifts({
  pin,
  staff,
  onBack,
  onDone,
  onActivity,
}: {
  pin: string;
  staff: Pick<Staff, "id" | "fullName">;
  onBack: () => void;
  onDone: (text: string) => void;
  onActivity: () => void;
}) {
  const repo = useRepository();
  const today = toLocalDate(new Date());
  const { data: shifts } = useRepoQuery(["rota"], (r) => r.listRotaShifts({ from: today, to: addDays(today, 14) }), [] as RotaShift[], [today]);
  const { data: team } = useRepoQuery(["staff"], (r) => r.listStaff(), [] as Staff[]);
  const mine = shifts.filter((s) => s.staffId === staff.id && Date.parse(s.startsAt) > Date.now());
  const colleagues = team.filter((s) => s.active && s.id !== staff.id);
  const nameOf = (id: string | null) => (id ? team.find((s) => s.id === id)?.fullName ?? "—" : "cualquiera");
  const [asking, setAsking] = useState<RotaShift | null>(null);
  const [toStaffId, setToStaffId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (shift: RotaShift, withdraw: boolean) => {
    setBusy(true);
    setError(null);
    onActivity();
    try {
      await repo.requestShiftSwap({ pin, shiftId: shift.id, toStaffId: withdraw ? null : toStaffId, note: withdraw ? "" : note, withdraw });
      onDone(withdraw ? `Solicitud retirada · ${dayLabel(shift.date)}` : `Cambio pedido · ${dayLabel(shift.date)} · lo verá el gerente`);
    } catch (err) {
      setError(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const choice = (active: boolean) =>
    `min-h-14 rounded-2xl border-2 px-4 text-lg font-bold ${
      active ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-800"
    }`;

  if (asking) {
    return (
      <div className="w-full max-w-lg space-y-4" data-testid="kiosk-swap-form">
        <p className="text-center text-2xl font-black">
          Pedir cambio · {dayLabel(asking.date)}
        </p>
        <p className="text-center text-lg text-slate-500">{slotLabel(asking)}</p>
        <p className="text-lg font-bold">¿Con quién?</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={choice(toStaffId === null)} onClick={() => (setToStaffId(null), onActivity())}>
            Cualquiera
          </button>
          {colleagues.map((c) => (
            <button key={c.id} type="button" className={choice(toStaffId === c.id)} onClick={() => (setToStaffId(c.id), onActivity())}>
              {c.fullName}
            </button>
          ))}
        </div>
        <input
          value={note}
          onChange={(e) => (setNote(e.target.value.slice(0, 200)), onActivity())}
          placeholder="Motivo (opcional)"
          aria-label="Motivo del cambio"
          className="min-h-14 w-full rounded-2xl border border-slate-300 px-4 text-lg dark:border-slate-700 dark:bg-slate-800"
        />
        {error && (
          <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-lg font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-200">
            {error}
          </p>
        )}
        <button type="button" disabled={busy} onClick={() => void send(asking, false)} className="min-h-20 w-full rounded-3xl bg-emerald-600 text-2xl font-black text-white disabled:opacity-50">
          Enviar solicitud
        </button>
        <button type="button" onClick={() => setAsking(null)} className="min-h-14 w-full rounded-3xl border-2 border-slate-300 text-lg font-bold dark:border-slate-700">
          Volver
        </button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-lg space-y-3" data-testid="kiosk-shifts">
      <p className="text-center text-2xl font-black">Mis turnos · {staff.fullName}</p>
      {error && (
        <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-lg font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-200">
          {error}
        </p>
      )}
      {mine.length === 0 && <p className="text-center text-lg text-slate-500">No tienes turnos en las próximas dos semanas.</p>}
      {mine.map((s) => (
        <div key={s.id} className="flex items-center gap-3 rounded-3xl bg-white p-4 shadow-sm dark:bg-slate-800">
          <div className="flex-1">
            <p className="text-lg font-extrabold">{dayLabel(s.date)}</p>
            <p className="text-slate-500">{slotLabel(s)}</p>
            {s.swap && <p className="font-bold text-amber-700 dark:text-amber-400">Cambio pedido (con {nameOf(s.swap.toStaffId)})</p>}
          </div>
          {s.swap ? (
            <button type="button" disabled={busy} onClick={() => void send(s, true)} className="min-h-14 rounded-2xl border-2 border-slate-300 px-4 text-base font-bold dark:border-slate-600">
              Retirar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAsking(s);
                setToStaffId(null);
                setNote("");
                setError(null);
                onActivity();
              }}
              className="min-h-14 rounded-2xl bg-slate-900 px-4 text-base font-bold text-white dark:bg-emerald-500 dark:text-slate-950"
            >
              Pedir cambio
            </button>
          )}
        </div>
      ))}
      <button type="button" onClick={onBack} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-3xl border-2 border-slate-300 text-lg font-bold dark:border-slate-700">
        <ArrowLeft className="h-5 w-5" /> Volver
      </button>
    </div>
  );
}
