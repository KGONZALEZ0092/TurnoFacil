import { useState } from "react";
import { KeyRound, Pencil, Plus } from "lucide-react";
import { isWeakPin, type Staff, type StaffRole } from "../../domain";
import { isValidPin } from "../../repositories/Repository";
import { repoErrorMessage, useRepository } from "../../repositories/react";
import { ROLE_LABEL, bigBtn, card, tabBtn } from "./ui";

const EDITABLE_ROLES: StaffRole[] = ["waiter", "kitchen", "manager"];

interface Draft {
  id?: string;
  fullName: string;
  role: StaffRole;
  weight: string;
  active: boolean;
}

/** Alta y edición del equipo, y cambio de PIN. */
export function StaffTab({ staff, onToast }: { staff: Staff[]; onToast: (msg: string) => void }) {
  const repo = useRepository();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pinFor, setPinFor] = useState<Staff | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!draft) return;
    const weight = Number(draft.weight.replace(",", "."));
    if (!draft.fullName.trim()) return setError("Escribe el nombre");
    if (!(weight > 0 && weight <= 5)) return setError("El peso de propinas va de 0,1 a 5 (1 = normal)");
    setBusy(true);
    try {
      const saved = await repo.upsertStaff({ id: draft.id, fullName: draft.fullName, role: draft.role, weight, active: draft.active });
      onToast(draft.id ? "Cambios guardados" : `${saved.fullName} añadido al equipo. Ponle un PIN.`);
      setDraft(null);
      if (!draft.id) {
        setPinFor(saved);
        setPin("");
      }
    } catch (err) {
      setError(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const savePin = async () => {
    if (!pinFor) return;
    if (!isValidPin(pin)) return setError("El PIN son 4 números");
    if (isWeakPin(pin)) return setError("PIN demasiado fácil (evita 1111 o 1234)");
    setBusy(true);
    try {
      await repo.setStaffPin(pinFor.id, pin);
      onToast(`PIN de ${pinFor.fullName} cambiado`);
      setPinFor(null);
    } catch (err) {
      setError(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const open = (d: Draft) => {
    setError(null);
    setPinFor(null);
    setDraft(d);
  };

  return (
    <div className="space-y-4">
      <button type="button" className={bigBtn("primary")} onClick={() => open({ fullName: "", role: "waiter", weight: "1", active: true })}>
        <Plus className="h-5 w-5" /> Añadir persona
      </button>

      {draft && (
        <div className={`${card} space-y-3 border-emerald-300 dark:border-emerald-800`}>
          <h3 className="text-base font-extrabold">{draft.id ? "Editar persona" : "Nueva persona"}</h3>
          <input
            autoFocus
            value={draft.fullName}
            onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
            placeholder="Nombre y apellido"
            className="min-h-12 w-full rounded-2xl border border-slate-200 px-4 text-base dark:border-slate-700 dark:bg-slate-800"
          />
          {draft.role !== "owner" && (
            <div className="flex flex-wrap gap-2">
              {EDITABLE_ROLES.map((r) => (
                <button key={r} type="button" className={tabBtn(draft.role === r)} onClick={() => setDraft({ ...draft, role: r })}>
                  {ROLE_LABEL[r]}
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-3 text-sm font-bold">
            Peso en el reparto de propinas
            <input
              inputMode="decimal"
              value={draft.weight}
              onChange={(e) => setDraft({ ...draft, weight: e.target.value })}
              className="min-h-12 w-20 rounded-2xl border border-slate-200 px-3 text-center text-base dark:border-slate-700 dark:bg-slate-800"
            />
          </label>
          {draft.id && draft.role !== "owner" && (
            <label className="flex min-h-12 items-center gap-3 text-sm font-bold">
              <input type="checkbox" className="h-6 w-6" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
              En activo (si no, no sale en el cuadrante ni puede entrar)
            </label>
          )}
          {error && <p className="text-sm font-bold text-rose-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={`${bigBtn("primary")} flex-1`} onClick={save} disabled={busy}>
              Guardar
            </button>
            <button type="button" className={bigBtn()} onClick={() => setDraft(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {pinFor && (
        <div className={`${card} space-y-3 border-sky-300 dark:border-sky-800`}>
          <h3 className="text-base font-extrabold">Nuevo PIN para {pinFor.fullName}</h3>
          <input
            autoFocus
            inputMode="numeric"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            placeholder="4 números"
            className="min-h-14 w-40 rounded-2xl border border-slate-200 px-4 text-center text-2xl font-extrabold tracking-[0.4em] dark:border-slate-700 dark:bg-slate-800"
            aria-label="Nuevo PIN"
          />
          <p className="text-xs text-slate-500">Díselo en persona. No se vuelve a mostrar.</p>
          {error && <p className="text-sm font-bold text-rose-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={`${bigBtn("primary")} flex-1`} onClick={savePin} disabled={busy}>
              Guardar PIN
            </button>
            <button type="button" className={bigBtn()} onClick={() => setPinFor(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      <ul className="grid gap-2 sm:grid-cols-2">
        {staff.map((s) => (
          <li key={s.id} className={`${card} flex items-center gap-3 ${s.active ? "" : "opacity-60"}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-extrabold">{s.fullName}</p>
              <p className="text-xs text-slate-500">
                {ROLE_LABEL[s.role]} · peso {String(s.weight).replace(".", ",")}
                {!s.active && " · de baja"}
              </p>
            </div>
            <button
              type="button"
              className={bigBtn()}
              aria-label={`Editar ${s.fullName}`}
              onClick={() => open({ id: s.id, fullName: s.fullName, role: s.role, weight: String(s.weight).replace(".", ","), active: s.active })}
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              className={bigBtn()}
              aria-label={`Cambiar PIN de ${s.fullName}`}
              onClick={() => {
                setDraft(null);
                setError(null);
                setPin("");
                setPinFor(s);
              }}
            >
              <KeyRound className="h-4 w-4" /> PIN
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
