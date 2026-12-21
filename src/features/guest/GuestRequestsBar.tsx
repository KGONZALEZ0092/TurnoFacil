import { BellRing, Check, Receipt, Smartphone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GUEST_REQUEST_LABEL, guestRequestTotal, type GuestRequest } from "../../domain/guest";
import { modifiersLabel } from "../../domain/menu";
import { formatEur } from "../../domain/money";
import type { FloorElement, Id } from "../../domain/types";
import { repoErrorMessage, useRepository } from "../../repositories/react";

const ago = (iso: string) => {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  return m === 0 ? "ahora" : `hace ${m} min`;
};

/**
 * Pedidos y avisos que hacen los clientes desde el QR de su mesa. Vibra y avisa al llegar uno nuevo;
 * la sala acepta el pedido (pasa a la comanda y se envía), lo rechaza, o marca el aviso como atendido.
 */
export function GuestRequestsBar({
  requests,
  tables,
  staffId,
  hidden,
  onToast,
  onOpenTable,
}: {
  requests: readonly GuestRequest[];
  tables: readonly FloorElement[];
  staffId: Id | null;
  /** Oculta el botón (p. ej. con una mesa abierta) sin dejar de avisar de lo nuevo. */
  hidden?: boolean;
  onToast: (msg: string) => void;
  onOpenTable?: (tableId: Id) => void;
}) {
  const repo = useRepository();
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<Id | null>(null);
  const label = (tableId: Id) => tables.find((t) => t.id === tableId)?.label ?? "?";

  const seen = useRef<Set<Id> | null>(null);
  useEffect(() => {
    const ids = new Set(requests.map((r) => r.id));
    if (seen.current) {
      const fresh = requests.filter((r) => !seen.current!.has(r.id));
      if (fresh.length > 0) {
        if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.([250, 100, 250]);
        const f = fresh[0];
        onToast(`Mesa ${label(f.tableId)}: ${f.kind === "order" ? "nuevo pedido desde la carta QR" : GUEST_REQUEST_LABEL[f.kind].toLowerCase()}`);
      }
    }
    seen.current = ids;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requests]);

  const act = async (r: GuestRequest, action: "accept" | "reject" | "done") => {
    setBusyId(r.id);
    try {
      await repo.resolveGuestRequest(r.id, action, { staffId: staffId ?? undefined });
      onToast(
        action === "accept" ? `Mesa ${label(r.tableId)}: pedido enviado a barra/cocina` : action === "reject" ? `Mesa ${label(r.tableId)}: pedido rechazado` : `Mesa ${label(r.tableId)}: atendido`,
      );
    } catch (err) {
      onToast(repoErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const orders = requests.filter((r) => r.kind === "order").length;
  if (requests.length === 0 && !open) return null;
  return (
    <>
      {!hidden && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pointer-events-auto flex min-h-14 items-center gap-2 rounded-full bg-amber-500 px-6 text-base font-extrabold text-slate-950 shadow-xl shadow-amber-900/30"
        >
          <Smartphone className="h-5 w-5" aria-hidden="true" /> Clientes ({requests.length}){orders > 0 ? ` · ${orders} ${orders === 1 ? "pedido" : "pedidos"}` : ""}
        </button>
      )}
      {open && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Peticiones de clientes"
            className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-slate-900 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">Desde la carta QR</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            {requests.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No hay nada pendiente.</p>}
            {requests.map((r) => (
              <section key={r.id} data-testid="guest-request" className={`mt-3 rounded-xl border-2 p-3 ${r.kind === "order" ? "border-amber-300 dark:border-amber-700" : "border-sky-300 dark:border-sky-700"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-lg font-black">Mesa {label(r.tableId)}</h4>
                    <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                      {r.kind === "bill" ? <Receipt className="mr-1 inline h-4 w-4" aria-hidden="true" /> : r.kind === "waiter" ? <BellRing className="mr-1 inline h-4 w-4" aria-hidden="true" /> : null}
                      {GUEST_REQUEST_LABEL[r.kind]} · {ago(r.createdAt)}
                    </p>
                  </div>
                  {onOpenTable && (
                    <button type="button" onClick={() => { setOpen(false); onOpenTable(r.tableId); }} className="min-h-11 shrink-0 rounded-xl border border-slate-300 px-3 text-sm font-bold dark:border-slate-600">
                      Ver mesa
                    </button>
                  )}
                </div>
                {r.kind === "order" && (
                  <>
                    <ul className="mt-2 space-y-1 text-sm">
                      {r.items.map((i, k) => (
                        <li key={k} className="flex justify-between gap-2">
                          <span>
                            <b>{i.qty}× {i.name}</b>
                            {(i.modifiers.length > 0 || i.note) && <span className="block text-xs text-slate-500">{[modifiersLabel(i.modifiers), i.note].filter(Boolean).join(" · ")}</span>}
                          </span>
                          <span className="tabular-nums">{formatEur(i.unitPriceCents * i.qty)}</span>
                        </li>
                      ))}
                    </ul>
                    {r.note && <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-sm font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">Nota: {r.note}</p>}
                    <p className="mt-2 text-right text-base font-black">Total {formatEur(guestRequestTotal(r))}</p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button type="button" disabled={busyId === r.id} onClick={() => void act(r, "reject")} className="min-h-12 rounded-xl border-2 border-rose-300 text-base font-extrabold text-rose-700 disabled:opacity-50 dark:text-rose-300">
                        Rechazar
                      </button>
                      <button type="button" disabled={busyId === r.id} onClick={() => void act(r, "accept")} className="flex min-h-12 items-center justify-center gap-1 rounded-xl bg-emerald-600 text-base font-extrabold text-white disabled:opacity-50">
                        <Check className="h-5 w-5" aria-hidden="true" /> Aceptar y enviar
                      </button>
                    </div>
                  </>
                )}
                {r.kind !== "order" && (
                  <button type="button" disabled={busyId === r.id} onClick={() => void act(r, "done")} className="mt-2 min-h-12 w-full rounded-xl bg-sky-600 text-base font-extrabold text-white disabled:opacity-50">
                    Atendido
                  </button>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
