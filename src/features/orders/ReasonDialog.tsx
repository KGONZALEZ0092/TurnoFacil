import { X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { MIN_ADJUST_REASON } from "../../domain/order";

/**
 * Motivo obligatorio y, si quien está en el móvil no es gerente, el PIN de un gerente
 * (lo teclea el encargado en ese momento). Queda registrado quién y por qué.
 */
export function ReasonDialog({
  title,
  description,
  confirmLabel,
  needsPin,
  reasonRequired = true,
  quickReasons = [],
  children,
  canConfirm = true,
  onCancel,
  onConfirm,
}: {
  title: string;
  description?: string;
  confirmLabel: string;
  needsPin: boolean;
  reasonRequired?: boolean;
  quickReasons?: readonly string[];
  children?: ReactNode;
  canConfirm?: boolean;
  onCancel: () => void;
  onConfirm: (input: { reason: string; managerPin?: string }) => Promise<boolean>;
}) {
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const reasonOk = !reasonRequired || reason.trim().length >= MIN_ADJUST_REASON;
  const pinOk = !needsPin || /^\d{4}$/.test(pin);

  const submit = async () => {
    if (!reasonOk || !pinOk || busy || !canConfirm) return;
    setBusy(true);
    const ok = await onConfirm({ reason: reason.trim(), managerPin: needsPin ? pin : undefined });
    setBusy(false);
    if (!ok) setPin("");
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-slate-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-extrabold">{title}</h3>
            {description && <p className="text-sm text-slate-500">{description}</p>}
          </div>
          <button type="button" onClick={onCancel} aria-label="Cerrar" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children && <div className="mt-3">{children}</div>}
        {reasonRequired && (
          <>
            {quickReasons.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {quickReasons.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className={`min-h-11 rounded-full border px-3.5 text-sm font-bold ${reason === r ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 dark:border-slate-600"}`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
            <label className="mt-3 block text-sm font-bold">
              Motivo
              <input
                value={reason}
                maxLength={120}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Por qué (queda registrado)"
                className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3 text-base font-normal dark:border-slate-600 dark:bg-slate-800"
              />
            </label>
          </>
        )}
        {needsPin && (
          <label className="mt-3 block text-sm font-bold">
            PIN de un gerente
            <input
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              inputMode="numeric"
              type="password"
              autoComplete="off"
              placeholder="••••"
              className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3 text-center text-2xl tracking-[0.5em] dark:border-slate-600 dark:bg-slate-800"
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">Que lo teclee el encargado: solo autoriza esto.</span>
          </label>
        )}
        <button
          type="button"
          disabled={!reasonOk || !pinOk || busy || !canConfirm}
          onClick={() => void submit()}
          className="mt-4 min-h-14 w-full rounded-xl bg-slate-900 text-lg font-extrabold text-white disabled:opacity-40 dark:bg-emerald-500 dark:text-slate-950"
        >
          {busy ? "Guardando…" : confirmLabel}
        </button>
      </div>
    </div>
  );
}
