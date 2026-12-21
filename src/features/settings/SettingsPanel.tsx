import { useEffect, useState } from "react";
import { Minus, Plus, QrCode } from "lucide-react";
import { GUEST_MODES, type GuestOrderingMode } from "../../domain/guest";
import type { Restaurant, TipSplitMode } from "../../domain";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";
import { bigBtn, card, tabBtn } from "../team/ui";

const TIP_MODES: { id: TipSplitMode; label: string; hint: string }[] = [
  { id: "hours", label: "Por horas", hint: "Según las horas fichadas en el turno" },
  { id: "weight", label: "Por peso", hint: "Según el peso de cada persona (Equipo › Personas)" },
  { id: "equal", label: "Partes iguales", hint: "Lo mismo para todos los que trabajan" },
];

interface Draft {
  name: string;
  alertMinutes: number;
  hasKitchenDisplay: boolean;
  tipSplitMode: TipSplitMode;
  guestOrdering: GuestOrderingMode;
}
const draftOf = (r: Restaurant): Draft => ({
  name: r.name,
  alertMinutes: r.alertMinutes,
  hasKitchenDisplay: r.hasKitchenDisplay,
  tipSplitMode: r.tipSplitMode,
  guestOrdering: r.guestOrdering,
});

/** Ajustes del local (solo gerente): nombre, aviso de demora en cocina, pantalla de cocina y reparto de propinas. */
export function SettingsPanel({ onToast, onTableQr }: { onToast: (msg: string) => void; onTableQr?: () => void }) {
  const repo = useRepository();
  const { data: restaurant } = useRepoQuery(["restaurant"], (r) => r.getRestaurant(), null as Restaurant | null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (restaurant && !draft) setDraft(draftOf(restaurant));
  }, [restaurant, draft]);
  if (!restaurant || !draft) return <p className={card}>Cargando…</p>;

  const saved = draftOf(restaurant);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const setAlert = (n: number) => setDraft({ ...draft, alertMinutes: Math.min(90, Math.max(1, n)) });

  const save = async () => {
    setSaving(true);
    try {
      const next = await repo.updateSettings({ ...draft, name: draft.name.trim() });
      setDraft(draftOf(next));
      onToast("Ajustes guardados");
    } catch (err) {
      onToast(repoErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4" data-testid="settings">
      <section className={`${card} space-y-2`}>
        <label htmlFor="tf-name" className="text-base font-extrabold">
          Nombre del local
        </label>
        <p className="text-sm text-slate-500">Sale en los tickets y en la pantalla de acceso.</p>
        <input
          id="tf-name"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          className="min-h-12 w-full rounded-2xl border border-slate-200 px-4 text-base dark:border-slate-700 dark:bg-slate-800"
        />
      </section>

      <section className={`${card} space-y-3`}>
        <h3 className="text-base font-extrabold">Aviso de demora en cocina y barra</h3>
        <p className="text-sm text-slate-500">
          A partir de estos minutos una comanda sale en <b>DEMORA</b> (ámbar); al doble, en <b>CRÍTICA</b> (rojo).
        </p>
        <div className="flex items-center gap-3">
          <button type="button" className={bigBtn()} onClick={() => setAlert(draft.alertMinutes - 1)} aria-label="Menos minutos">
            <Minus className="h-5 w-5" />
          </button>
          <span className="min-w-[6rem] text-center text-2xl font-black tabular-nums" data-testid="alert-minutes">
            {draft.alertMinutes} min
          </span>
          <button type="button" className={bigBtn()} onClick={() => setAlert(draft.alertMinutes + 1)} aria-label="Más minutos">
            <Plus className="h-5 w-5" />
          </button>
        </div>
      </section>

      <section className={`${card} space-y-3`}>
        <h3 className="text-base font-extrabold">Pantalla en cocina</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className={tabBtn(draft.hasKitchenDisplay)} aria-pressed={draft.hasKitchenDisplay} onClick={() => setDraft({ ...draft, hasKitchenDisplay: true })}>
            Sí, hay pantalla (KDS)
          </button>
          <button type="button" className={tabBtn(!draft.hasKitchenDisplay)} aria-pressed={!draft.hasKitchenDisplay} onClick={() => setDraft({ ...draft, hasKitchenDisplay: false })}>
            No, sin pantalla
          </button>
        </div>
        <p className="text-sm text-slate-500">
          {draft.hasKitchenDisplay
            ? "Lo pedido se envía a la pantalla de cocina/barra y no se cobra hasta enviarlo."
            : "Modo híbrido: el camarero sirve y cobra desde la mesa sin esperar a la pantalla de cocina."}
        </p>
      </section>

      <section className={`${card} space-y-3`}>
        <h3 className="text-base font-extrabold">Reparto de propinas al cerrar turno</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          {TIP_MODES.map((m) => (
            <button key={m.id} type="button" className={tabBtn(draft.tipSplitMode === m.id)} aria-pressed={draft.tipSplitMode === m.id} onClick={() => setDraft({ ...draft, tipSplitMode: m.id })}>
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-sm text-slate-500">{TIP_MODES.find((m) => m.id === draft.tipSplitMode)?.hint}. Se puede cambiar al cerrar cada turno.</p>
      </section>

      <section className={`${card} space-y-3`} aria-labelledby="guest-mode-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="guest-mode-title" className="text-base font-extrabold">Carta QR en las mesas</h3>
          {onTableQr && (
            <button type="button" className={bigBtn()} onClick={onTableQr}>
              <QrCode className="h-4 w-4" aria-hidden="true" /> QR de mesas
            </button>
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {GUEST_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={draft.guestOrdering === m.id}
              onClick={() => setDraft({ ...draft, guestOrdering: m.id })}
              className={`min-h-14 rounded-2xl border-2 px-3 py-2 text-left ${draft.guestOrdering === m.id ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40" : "border-slate-200 dark:border-slate-700"}`}
            >
              <span className="block text-base font-extrabold">{m.label}</span>
              <span className="block text-sm text-slate-600 dark:text-slate-300">{m.hint}</span>
            </button>
          ))}
        </div>
        <p className="text-sm text-slate-500">Cada mesa tiene su QR: el cliente ve la carta con precios y alérgenos sin instalar nada. El pago sigue siendo con el camarero.</p>
      </section>

      <div className="sticky bottom-3 flex gap-2">
        <button type="button" className={`${bigBtn("primary")} min-h-14 flex-1 text-base shadow-lg`} disabled={!dirty || saving || !draft.name.trim()} onClick={save}>
          {dirty ? "Guardar ajustes" : "Guardado"}
        </button>
        {dirty && (
          <button type="button" className={`${bigBtn()} min-h-14 shadow-lg`} onClick={() => setDraft(saved)}>
            Deshacer
          </button>
        )}
      </div>
    </div>
  );
}
