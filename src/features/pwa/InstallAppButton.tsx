import { Download, PlusSquare, Share, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { installState, promptInstall, subscribeInstall } from "./installPrompt";

/**
 * Botón «Instalar app»: en Android/Chrome/Edge abre el diálogo del navegador; en iPhone/iPad
 * explica los dos pasos de Safari. No aparece si ya está instalada o el navegador no lo permite.
 */
export function InstallAppButton({ className = "" }: { className?: string }) {
  const state = useSyncExternalStore(subscribeInstall, () => installState(), () => "unavailable" as const);
  const [showIos, setShowIos] = useState(false);
  useEffect(() => {
    if (!showIos) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShowIos(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showIos]);

  if (state === "installed" || state === "unavailable") return null;

  return (
    <>
      <button
        type="button"
        onClick={() => (state === "ios" ? setShowIos(true) : void promptInstall())}
        className={`inline-flex min-h-12 items-center gap-2 rounded-full bg-emerald-600 px-5 py-2 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-700 ${className}`}
      >
        <Download className="h-4 w-4" /> Instalar app
      </button>
      {showIos && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-3 sm:items-center" onClick={() => setShowIos(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white p-5 text-slate-900 shadow-xl dark:bg-slate-900 dark:text-slate-100"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 id="ios-install-title" className="text-lg font-black">Instalar en iPhone / iPad</h2>
              <button type="button" aria-label="Cerrar" onClick={() => setShowIos(false)} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl">
                <X className="h-5 w-5" />
              </button>
            </div>
            <ol className="space-y-3 text-sm">
              <li className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800"><Share className="h-5 w-5 text-sky-600" /></span>
                <span>Abre esta página en <b>Safari</b> y toca <b>Compartir</b> (abajo o arriba).</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800"><PlusSquare className="h-5 w-5" /></span>
                <span>Elige <b>Añadir a pantalla de inicio</b> y pulsa <b>Añadir</b>.</span>
              </li>
            </ol>
            <p className="mt-3 text-xs text-slate-500">Se abrirá a pantalla completa, con el icono de TurnoFácil, como una app más.</p>
            <button type="button" onClick={() => setShowIos(false)} className="mt-4 min-h-12 w-full rounded-xl bg-slate-900 font-bold text-white dark:bg-emerald-500 dark:text-slate-950">
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
}
