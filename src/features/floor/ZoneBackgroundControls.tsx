import { ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BACKGROUND_OPACITY } from "../../domain/floor";
import type { Zone } from "../../domain/types";
import { repoErrorMessage, useRepository } from "../../repositories/react";
import { shrinkImage } from "./image";

/**
 * Foto o plano de fondo de la zona (solo gerente, en «Editar plano»): subir, quitar y transparencia.
 * Ayuda a colocar las mesas encima del local real (o de un plano dibujado).
 */
export function ZoneBackgroundControls({ zone, onToast }: { zone: Zone; onToast: (msg: string) => void }) {
  const repo = useRepository();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [opacity, setOpacity] = useState(zone.backgroundOpacity);
  useEffect(() => setOpacity(zone.backgroundOpacity), [zone.id, zone.backgroundOpacity]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      onToast(ok);
    } catch (err) {
      onToast(err instanceof Error && !("code" in err) ? err.message : repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const pick = (file: File | undefined) => {
    if (!file) return;
    void run(async () => repo.setZoneBackground(zone.id, { image: await shrinkImage(file) }), `Foto de fondo puesta en ${zone.name}`);
    if (input.current) input.current.value = "";
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 text-sm dark:border-slate-800 dark:bg-slate-900" data-testid="zone-background">
      <input ref={input} type="file" accept="image/*" className="sr-only" aria-label={`Foto de fondo de ${zone.name}`} onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 px-3 font-bold disabled:opacity-50 dark:border-slate-600">
        <ImagePlus className="h-4 w-4" /> {zone.backgroundUrl ? "Cambiar foto de fondo" : "Foto de fondo"}
      </button>
      {zone.backgroundUrl && (
        <>
          <label className="flex min-h-11 items-center gap-2 px-1 font-bold">
            Transparencia
            <input
              type="range"
              min={BACKGROUND_OPACITY.min}
              max={BACKGROUND_OPACITY.max}
              step={5}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              onPointerUp={() => opacity !== zone.backgroundOpacity && void run(() => repo.setZoneBackground(zone.id, { opacity }), "Transparencia guardada")}
              onKeyUp={() => opacity !== zone.backgroundOpacity && void run(() => repo.setZoneBackground(zone.id, { opacity }), "Transparencia guardada")}
              className="w-28 accent-indigo-600"
            />
            <span className="w-10 tabular-nums">{opacity}%</span>
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => window.confirm("¿Quitar la foto de fondo de esta zona?") && void run(() => repo.setZoneBackground(zone.id, { image: null }), "Foto de fondo quitada")}
            className="flex min-h-11 items-center gap-1.5 rounded-xl border border-rose-200 px-3 font-bold text-rose-700 disabled:opacity-50 dark:border-rose-900 dark:text-rose-300"
          >
            <Trash2 className="h-4 w-4" /> Quitar
          </button>
        </>
      )}
      <span className="text-xs text-slate-500">Se estira al plano: haz la foto desde arriba o usa un plano dibujado.</span>
    </div>
  );
}
