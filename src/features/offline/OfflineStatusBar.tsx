import { useEffect, useState } from "react";
import { AlertTriangle, CloudOff, RefreshCw, Wifi } from "lucide-react";
import { useRepository } from "../../repositories/react";
import { isOfflineAware, type OfflineStatus } from "../../repositories/offline/OfflineRepository";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Aviso de conexión: sin red, cuántos cambios quedan guardados en el dispositivo; al volver,
 * la sincronización; y los cambios que el servidor no aceptó. En la demo, botón para probarlo.
 */
export function OfflineStatusBar() {
  const repo = useRepository();
  const aware = isOfflineAware(repo) ? repo : null;
  const [status, setStatus] = useState<OfflineStatus | null>(() => aware?.getOfflineStatus() ?? null);

  useEffect(() => {
    if (!aware) return;
    setStatus(aware.getOfflineStatus());
    return aware.onOfflineStatus(setStatus);
  }, [aware]);

  if (!aware || !status) return null;
  const isDemo = repo.kind === "demo";
  const offline = !status.online;

  return (
    <div className="print:hidden">
      {(offline || status.pending > 0 || status.syncing) && (
        <div
          role="status"
          className={`flex flex-wrap items-center gap-3 px-4 py-2 text-sm font-semibold ${
            offline ? "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" : "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100"
          }`}
        >
          {offline ? <CloudOff className="h-5 w-5 shrink-0" /> : <RefreshCw className={`h-5 w-5 shrink-0 ${status.syncing ? "animate-spin" : ""}`} />}
          <span className="flex-1">
            {offline
              ? `Sin conexión${status.simulated ? " (simulada)" : ""}. Puedes seguir tomando comandas y cobrando: ${
                  status.pending > 0 ? `${plural(status.pending, "cambio guardado", "cambios guardados")} en este dispositivo` : "se guardan en este dispositivo"
                } y se envían solos al volver la red.`
              : status.syncing
                ? `Sincronizando ${plural(status.pending, "cambio", "cambios")}…`
                : `${plural(status.pending, "cambio pendiente", "cambios pendientes")} de enviar.`}
          </span>
          {isDemo && status.simulated && (
            <button
              type="button"
              onClick={() => aware.setSimulatedOffline(false)}
              className="min-h-12 rounded-xl bg-white px-4 font-bold text-amber-900 shadow-sm active:scale-95 dark:bg-slate-800 dark:text-amber-100"
            >
              <Wifi className="mr-2 inline h-5 w-5" />
              Volver a conectar
            </button>
          )}
        </div>
      )}

      {status.failures.length > 0 && (
        <div role="alert" className="flex flex-wrap items-start gap-3 bg-rose-100 px-4 py-2 text-sm text-rose-900 dark:bg-rose-900/40 dark:text-rose-100">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="flex-1">
            <p className="font-bold">
              {plural(status.failures.length, "cambio hecho sin conexión no se pudo guardar", "cambios hechos sin conexión no se pudieron guardar")}. Revísalos:
            </p>
            <ul className="mt-1 list-disc pl-5">
              {status.failures.map((f) => (
                <li key={f.id}>
                  {f.label}: {f.message}
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => aware.clearSyncFailures()}
            className="min-h-12 rounded-xl bg-white px-4 font-bold text-rose-900 shadow-sm active:scale-95 dark:bg-slate-800 dark:text-rose-100"
          >
            Entendido
          </button>
        </div>
      )}

      {isDemo && !status.simulated && status.pending === 0 && (
        <div className="flex justify-end px-4 pt-2">
          <button
            type="button"
            onClick={() => aware.setSimulatedOffline(true)}
            className="min-h-12 rounded-xl border border-dashed border-slate-300 px-4 text-sm font-semibold text-slate-600 active:scale-95 dark:border-slate-700 dark:text-slate-300"
          >
            <CloudOff className="mr-2 inline h-5 w-5" />
            Probar sin conexión (demo)
          </button>
        </div>
      )}
    </div>
  );
}
