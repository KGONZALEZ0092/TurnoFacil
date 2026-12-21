import { BellRing, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { modifiersLabel } from "../../domain/menu";
import type { FloorElement, Id, Ticket, TicketLine } from "../../domain/types";
import { repoErrorMessage, useRepository } from "../../repositories/react";

/** Lo listo en barra/cocina que aún no se ha llevado a la mesa. */
export function pickupLines(t: Ticket): TicketLine[] {
  return t.lines.filter((l) => l.status === "ready" && l.servedAt === null && l.voidReason === null);
}

/**
 * Aviso al camarero: cuando cocina o barra marcan algo como «Lista», vibra el móvil y sale en
 * «Para recoger». Con `staffId`, solo sus mesas (o las que no tienen camarero).
 */
export function PickupBar({
  tickets,
  tables,
  staffId,
  onToast,
}: {
  tickets: readonly Ticket[];
  tables: readonly FloorElement[];
  staffId: Id | null;
  onToast: (msg: string) => void;
}) {
  const repo = useRepository();
  const [open, setOpen] = useState(false);
  const label = (tableId: Id) => tables.find((t) => t.id === tableId)?.label ?? "?";

  const mine = useMemo(
    () =>
      tickets
        .filter((t) => !staffId || t.waiterStaffId === null || t.waiterStaffId === staffId)
        .map((t) => ({ ticket: t, lines: pickupLines(t) }))
        .filter((x) => x.lines.length > 0),
    [tickets, staffId],
  );
  const count = mine.reduce((a, x) => a + x.lines.reduce((b, l) => b + l.qty, 0), 0);

  // Avisa solo de lo nuevo (no de lo que ya estaba listo al abrir la app).
  const seen = useRef<Set<Id> | null>(null);
  useEffect(() => {
    const ids = new Set(mine.flatMap((x) => x.lines.map((l) => l.id)));
    if (seen.current) {
      const fresh = mine.flatMap((x) => x.lines.filter((l) => !seen.current!.has(l.id)).map((l) => ({ l, table: label(x.ticket.tableId) })));
      if (fresh.length > 0) {
        if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.([180, 80, 180]);
        const first = fresh[0];
        onToast(`Para recoger · Mesa ${first.table}: ${first.l.qty}× ${first.l.name}${fresh.length > 1 ? ` y ${fresh.length - 1} más` : ""}`);
      }
    }
    seen.current = ids;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine]);

  const served = async (lines: TicketLine[]) => {
    try {
      for (const l of lines) await repo.markLineServed(l.id);
    } catch (err) {
      onToast(repoErrorMessage(err));
    }
  };

  if (count === 0 && !open) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 left-1/2 z-30 flex min-h-14 -translate-x-1/2 items-center gap-2 rounded-full bg-emerald-600 px-6 text-base font-extrabold text-white shadow-xl shadow-emerald-900/30"
      >
        <BellRing className="h-5 w-5" aria-hidden="true" /> Para recoger ({count})
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Para recoger"
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-slate-900 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">Para recoger</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            {mine.length === 0 && <p className="py-6 text-center text-sm text-slate-500">Nada pendiente de llevar.</p>}
            {mine.map(({ ticket, lines }) => (
              <section key={ticket.id} className="mt-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-base font-black">Mesa {label(ticket.tableId)}</h4>
                  {lines.length > 1 && (
                    <button type="button" onClick={() => void served(lines)} className="min-h-12 rounded-xl bg-emerald-600 px-4 text-sm font-extrabold text-white">
                      Todo servido
                    </button>
                  )}
                </div>
                {lines.map((l) => (
                  <div key={l.id} className="mt-1.5 flex min-h-12 items-center justify-between gap-2">
                    <div className="min-w-0 text-sm">
                      <div className="font-bold">
                        {l.qty}× {l.name} <span className="text-xs font-semibold text-slate-500">· {l.station === "bar" ? "Barra" : "Cocina"}</span>
                      </div>
                      {(l.modifiers.length > 0 || l.note) && (
                        <div className="text-xs text-slate-500">{[modifiersLabel(l.modifiers), l.note].filter(Boolean).join(" · ")}</div>
                      )}
                    </div>
                    <button type="button" onClick={() => void served([l])} className="min-h-12 shrink-0 rounded-xl border-2 border-emerald-600 px-4 text-sm font-extrabold text-emerald-700 dark:text-emerald-300">
                      Servido
                    </button>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
