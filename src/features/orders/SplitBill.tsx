import { Minus, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatEur, parseEurToCents } from "../../domain/money";
import { modifiersLabel } from "../../domain/menu";
import { equalShares, isBillable, planCheckout, ticketTotals, type CheckoutPart } from "../../domain/order";
import type { Ticket } from "../../domain/types";

type Mode = "all" | "items" | "equal" | "amount";

/** Entre cuántos falta por pagar, por comanda (sobrevive a cerrar y abrir el cobro). */
const peopleLeft = new Map<string, number>();
export const rememberSharePaid = (ticketId: string) => {
  const n = peopleLeft.get(ticketId);
  if (n && n > 1) peopleLeft.set(ticketId, n - 1);
};

export interface SplitChoice {
  part: CheckoutPart | undefined;
  amountCents: number;
  error: string | null;
}

/** Cobrar todo, unos productos, a partes iguales o un importe. Avisa al padre de lo que se va a cobrar. */
export function SplitBill({ ticket, onChange }: { ticket: Ticket; onChange: (c: SplitChoice) => void }) {
  const remaining = ticketTotals(ticket).remainingCents;
  const [mode, setMode] = useState<Mode>(peopleLeft.has(ticket.id) ? "equal" : "all");
  const [units, setUnits] = useState<Record<string, number>>({});
  const [people, setPeople] = useState(() => peopleLeft.get(ticket.id) ?? Math.max(2, ticket.guests ?? 2));
  const [amountEur, setAmountEur] = useState("");

  const open = ticket.lines.filter((l) => isBillable(l) && l.qty > l.paidQty);

  const choice: SplitChoice = useMemo(() => {
    let part: CheckoutPart | undefined;
    if (mode === "items") {
      const lines = Object.entries(units).filter(([, q]) => q > 0).map(([lineId, qty]) => ({ lineId, qty }));
      if (lines.length === 0) return { part: { lines }, amountCents: 0, error: "Elige qué se cobra" };
      part = { lines };
    } else if (mode === "equal") {
      if (people > 1) part = { amountCents: equalShares(remaining, people)[0] };
    } else if (mode === "amount") {
      part = { amountCents: parseEurToCents(amountEur) };
    }
    const plan = planCheckout(ticket, part);
    return plan.ok ? { part, amountCents: plan.amountCents, error: null } : { part, amountCents: 0, error: plan.error };
  }, [mode, units, people, amountEur, ticket, remaining]);

  useEffect(() => {
    if (mode === "equal") peopleLeft.set(ticket.id, people);
    else peopleLeft.delete(ticket.id);
  }, [mode, people, ticket.id]);
  useEffect(() => onChange(choice), [choice, onChange]);

  const tab = (m: Mode, label: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      onClick={() => setMode(m)}
      className={`min-h-12 rounded-xl px-2 text-sm font-bold ${mode === m ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700" data-testid="split-bill">
      <div className="flex items-center justify-between text-sm">
        <span className="font-bold">Pendiente</span>
        <span className="font-black">{formatEur(remaining)}</span>
      </div>
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Cómo se cobra">
        {tab("all", "Todo")}
        {tab("items", "Productos")}
        {tab("equal", "A partes")}
        {tab("amount", "Importe")}
      </div>

      {mode === "items" && (
        <div className="max-h-56 space-y-1 overflow-y-auto">
          {open.map((l) => {
            const left = l.qty - l.paidQty;
            const n = units[l.id] ?? 0;
            const set = (v: number) => setUnits((u) => ({ ...u, [l.id]: Math.max(0, Math.min(left, v)) }));
            return (
              <div key={l.id} className="flex min-h-12 items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 text-sm dark:bg-slate-800/60">
                <div className="min-w-0">
                  <div className="truncate font-bold">{l.name}</div>
                  <div className="text-xs text-slate-500">
                    {l.modifiers.length > 0 && `${modifiersLabel(l.modifiers)} · `}
                    {formatEur(l.priceCents)} · quedan {left}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => set(n - 1)} disabled={n === 0} aria-label={`Uno menos de ${l.name}`} className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-300 disabled:opacity-30 dark:border-slate-600">
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-6 text-center font-black">{n}</span>
                  <button type="button" onClick={() => set(n + 1)} disabled={n >= left} aria-label={`Uno más de ${l.name}`} className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-300 disabled:opacity-30 dark:border-slate-600">
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === "equal" && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold">Faltan por pagar</span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setPeople((p) => Math.max(1, p - 1))} aria-label="Una persona menos" className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600">
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-20 text-center text-sm font-black" data-testid="split-people">{people} {people === 1 ? "persona" : "personas"}</span>
            <button type="button" onClick={() => setPeople((p) => Math.min(30, p + 1))} aria-label="Una persona más" className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600">
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {mode === "amount" && (
        <label className="flex items-center justify-between gap-2 text-sm font-bold">
          Importe a cobrar (€)
          <input
            type="number"
            min="0"
            step="0.50"
            value={amountEur}
            onChange={(e) => setAmountEur(e.target.value)}
            placeholder="0.00"
            className="min-h-12 w-32 rounded-xl border border-slate-300 px-3 text-right text-base dark:border-slate-600 dark:bg-slate-800"
          />
        </label>
      )}

      {mode !== "all" && (
        <p className={`text-sm font-bold ${choice.error ? "text-amber-700 dark:text-amber-300" : ""}`}>
          {choice.error ?? `Ahora: ${formatEur(choice.amountCents)} · después quedan ${formatEur(Math.max(0, remaining - choice.amountCents))}`}
        </p>
      )}
    </div>
  );
}
