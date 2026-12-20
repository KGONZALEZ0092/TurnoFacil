import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Delete, LogOut } from "lucide-react";
import { KioskShifts } from "./KioskShifts";
import { ALLOWED_CLOCK_ACTIONS, clockStateOf, type ClockAction, type ClockState, type Staff } from "../../domain";
import { repoErrorMessage, useRepository } from "../../repositories/react";
import { CLOCK_ACTION_LABEL, hhmm } from "./ui";

const ACTION_TEXT: Record<ClockAction, string> = { in: "Entrada", pause: "Pausa", resume: "Vuelvo de la pausa", out: "Salida" };
const ACTION_TONE: Record<ClockAction, string> = {
  in: "bg-emerald-600 text-white",
  pause: "bg-amber-400 text-slate-950",
  resume: "bg-sky-600 text-white",
  out: "bg-rose-600 text-white",
};
const STATE_TEXT: Record<ClockState, string> = { out: "Ahora mismo: fuera", working: "Ahora mismo: trabajando", paused: "Ahora mismo: en pausa" };
/** Sin tocar nada, el kiosco vuelve a pedir PIN (nadie se queda «identificado» en la tablet). */
const IDLE_MS = 20_000;
const DONE_MS = 4_000;
/** Mirando los turnos o pidiendo un cambio se da más margen. */
const SHIFTS_IDLE_MS = 60_000;

type Phase =
  | { kind: "pin" }
  | { kind: "choose"; staff: Pick<Staff, "id" | "fullName">; state: ClockState }
  | { kind: "shifts"; staff: Pick<Staff, "id" | "fullName">; state: ClockState }
  | { kind: "done"; text: string };

/**
 * Kiosco de fichaje para una tablet compartida: cada persona teclea su PIN y ficha entrada, pausa
 * o salida. El PIN se comprueba en servidor al fichar (`clockByPin`), nunca se guarda en el dispositivo.
 */
export function KioskScreen({ restaurantName, onExit }: { restaurantName: string; onExit: () => void }) {
  const repo = useRepository();
  const [pin, setPin] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "pin" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const reset = useCallback(() => {
    setPin("");
    setPhase({ kind: "pin" });
    setError(null);
  }, []);
  const arm = useCallback((ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(reset, ms);
  }, [reset]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);

  const identify = async (code: string) => {
    setBusy(true);
    setError(null);
    try {
      const staff = await repo.verifyPin(code);
      if (!staff) {
        setPin("");
        setError("PIN no válido");
        return;
      }
      const entries = await repo.listTimeEntries({
        from: new Date(Date.now() - 48 * 3_600_000).toISOString(),
        to: new Date(Date.now() + 60_000).toISOString(),
        staffId: staff.id,
      });
      setPhase({ kind: "choose", staff, state: clockStateOf(entries, staff.id) });
      arm(IDLE_MS);
    } catch (err) {
      setPin("");
      setError(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const press = (d: string) => {
    if (busy || phase.kind !== "pin" || pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    setError(null);
    if (next.length === 4) void identify(next);
  };

  const act = async (action: ClockAction) => {
    setBusy(true);
    try {
      const r = await repo.clockByPin(pin, action);
      setPin("");
      setPhase({ kind: "done", text: `${CLOCK_ACTION_LABEL[action]} · ${r.staff.fullName} · ${hhmm(r.entry.at)}` });
      arm(DONE_MS);
    } catch (err) {
      setError(repoErrorMessage(err));
      arm(DONE_MS);
    } finally {
      setBusy(false);
    }
  };

  const key = "flex h-20 items-center justify-center rounded-3xl bg-white text-3xl font-black shadow-sm active:scale-95 active:bg-slate-100 disabled:opacity-40 dark:bg-slate-800";

  return (
    <div className="fixed inset-0 z-[55] flex flex-col bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-white" data-testid="kiosk">
      <header className="flex items-center justify-between gap-3 p-4">
        <div>
          <p className="text-lg font-black">{restaurantName}</p>
          <p className="text-sm text-slate-500">Kiosco de fichaje</p>
        </div>
        <p className="text-4xl font-black tabular-nums">{hhmm(now.toISOString())}</p>
        <button type="button" onClick={onExit} className="inline-flex min-h-12 items-center gap-2 rounded-2xl border border-slate-300 px-4 text-sm font-bold dark:border-slate-700">
          <LogOut className="h-4 w-4" /> Salir del kiosco
        </button>
      </header>

      <main className="flex flex-1 flex-col overflow-y-auto p-4">
        <div className="my-auto flex w-full flex-col items-center gap-6">
        {phase.kind === "pin" && (
          <>
            <p className="text-2xl font-extrabold">Teclea tu PIN para fichar</p>
            <div className="flex gap-4" aria-label="PIN" data-testid="kiosk-pin">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`h-5 w-5 rounded-full ${i < pin.length ? "bg-emerald-600" : "bg-slate-300 dark:bg-slate-700"}`} />
              ))}
            </div>
            {error && (
              <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-lg font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-200">
                {error}
              </p>
            )}
            <div className="grid w-full max-w-sm grid-cols-3 gap-3">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button key={d} type="button" className={key} onClick={() => press(d)} disabled={busy}>
                  {d}
                </button>
              ))}
              <span />
              <button type="button" className={key} onClick={() => press("0")} disabled={busy}>
                0
              </button>
              <button type="button" className={key} onClick={() => setPin((p) => p.slice(0, -1))} disabled={busy || pin.length === 0} aria-label="Borrar">
                <Delete className="h-7 w-7" />
              </button>
            </div>
          </>
        )}

        {phase.kind === "choose" && (
          <div className="w-full max-w-md space-y-4 text-center">
            <p className="text-3xl font-black">Hola, {phase.staff.fullName}</p>
            <p className="text-lg text-slate-500">{STATE_TEXT[phase.state]}</p>
            {error && (
              <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-lg font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-200">
                {error}
              </p>
            )}
            {ALLOWED_CLOCK_ACTIONS[phase.state].map((a) => (
              <button
                key={a}
                type="button"
                disabled={busy}
                onClick={() => void act(a)}
                className={`flex min-h-20 w-full items-center justify-center rounded-3xl text-2xl font-black shadow active:scale-[0.98] disabled:opacity-50 ${ACTION_TONE[a]}`}
              >
                {ACTION_TEXT[a]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setError(null);
                setPhase({ kind: "shifts", staff: phase.staff, state: phase.state });
                arm(SHIFTS_IDLE_MS);
              }}
              className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-3xl bg-white text-lg font-bold shadow-sm dark:bg-slate-800"
            >
              <CalendarDays className="h-5 w-5" /> Mis turnos y cambios
            </button>
            <button type="button" onClick={reset} className="min-h-14 w-full rounded-3xl border-2 border-slate-300 text-lg font-bold dark:border-slate-700">
              No soy yo
            </button>
          </div>
        )}

        {phase.kind === "shifts" && (
          <KioskShifts
            pin={pin}
            staff={phase.staff}
            onBack={() => {
              setPhase({ kind: "choose", staff: phase.staff, state: phase.state });
              arm(IDLE_MS);
            }}
            onDone={(text) => {
              setPin("");
              setPhase({ kind: "done", text });
              arm(DONE_MS);
            }}
            onActivity={() => arm(SHIFTS_IDLE_MS)}
          />
        )}

        {phase.kind === "done" && (
          <div className="space-y-3 text-center" role="status">
            <p className="text-6xl">✓</p>
            <p className="text-3xl font-black">{phase.text}</p>
            <button type="button" onClick={reset} className="min-h-14 rounded-3xl bg-slate-900 px-8 text-lg font-bold text-white dark:bg-emerald-500 dark:text-slate-950">
              Siguiente
            </button>
          </div>
        )}
        </div>
      </main>
    </div>
  );
}
