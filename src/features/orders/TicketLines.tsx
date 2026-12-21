import { Minus, MoreHorizontal, Plus, Users } from "lucide-react";
import { useState } from "react";
import { formatEur } from "../../domain/money";
import { MAX_GUESTS, modifiersLabel } from "../../domain/menu";
import { COURSES, isHeld, lineAmount, MAX_DISCOUNT_PCT, ticketTotals } from "../../domain/order";
import type { Course, Ticket, TicketLine } from "../../domain/types";
import { repoErrorMessage, useRepository } from "../../repositories/react";
import { AllergenChips } from "./AllergenChips";
import { ReasonDialog } from "./ReasonDialog";

const COMP_REASONS = ["Invita la casa", "Cliente habitual", "Compensación por espera"];
const VOID_REASONS = ["Error al pedir", "Devuelto por el cliente", "Se ha estropeado"];
const DISCOUNT_REASONS = ["Cliente habitual", "Amigos / familia", "Compensación"];
const COURSE_CYCLE: (Course | null)[] = [null, 1, 2, 3];
const courseShort = (c: Course | null) => (c === null ? "Ya" : COURSES.find((x) => x.id === c)!.short);

function lineState(l: TicketLine): { text: string; tone: string } {
  if (l.voidReason !== null) return { text: `Anulada · ${l.voidReason}`, tone: "text-rose-700 dark:text-rose-300" };
  if (l.status === "draft") return { text: "Sin enviar", tone: "text-amber-700 dark:text-amber-300" };
  if (isHeld(l)) return { text: "Esperando a «Marchar»", tone: "text-sky-700 dark:text-sky-300" };
  if (l.servedAt) return { text: "Servido", tone: "text-slate-500" };
  if (l.status === "ready") return { text: "¡Para recoger!", tone: "font-extrabold text-emerald-700 dark:text-emerald-400" };
  return { text: "En preparación", tone: "text-slate-500" };
}

type Adjust = { line: TicketLine; action: "comp" | "uncomp" | "void" } | { discount: true } | null;

/** Comanda de una mesa: líneas por tiempos, «Marchar», servido, invitar/anular, comensales, descuento y totales. */
export function TicketLines({
  tableId,
  ticket,
  isManager,
  onChangeQty,
  onToast,
}: {
  tableId: string;
  ticket: Ticket | null;
  isManager: boolean;
  onChangeQty: (line: TicketLine, delta: number) => void;
  onToast: (msg: string) => void;
}) {
  const repo = useRepository();
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<Adjust>(null);
  const [discountPct, setDiscountPct] = useState(10);
  const lines = ticket?.lines ?? [];
  const totals = ticket ? ticketTotals(ticket) : null;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) onToast(ok);
      return true;
    } catch (err) {
      onToast(repoErrorMessage(err));
      return false;
    }
  };

  const groups: { course: Course | null; label: string; lines: TicketLine[] }[] = [
    { course: null, label: "Bebidas y al momento", lines: lines.filter((l) => l.course === null) },
    ...COURSES.map((c) => ({ course: c.id, label: c.label, lines: lines.filter((l) => l.course === c.id) })),
  ].filter((g) => g.lines.length > 0);
  const showHeaders = groups.length > 1 || groups.some((g) => g.course !== null);

  const setGuests = (n: number | null) => void run(() => repo.setGuests(tableId, n));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mt-3 flex items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800" aria-label="Comensales">
          <Users className="ml-1.5 h-4 w-4 text-slate-500" aria-hidden="true" />
          <button
            type="button"
            aria-label="Un comensal menos"
            disabled={!ticket?.guests || ticket.guests <= 1}
            onClick={() => setGuests((ticket?.guests ?? 1) - 1)}
            className="flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="min-w-[4.5rem] text-center text-sm font-extrabold" data-testid="guests">
            {ticket?.guests ? `${ticket.guests} pax` : "¿Pax?"}
          </span>
          <button
            type="button"
            aria-label="Un comensal más"
            disabled={(ticket?.guests ?? 0) >= MAX_GUESTS}
            onClick={() => setGuests((ticket?.guests ?? 0) + 1)}
            className="flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        {ticket && lines.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setDiscountPct(ticket.discountPct || 10);
              setAdjust({ discount: true });
            }}
            disabled={ticket.paidCents > 0}
            className={`ml-auto min-h-12 rounded-xl px-3.5 text-sm font-bold disabled:opacity-40 ${
              ticket.discountPct > 0 ? "bg-violet-600 text-white" : "border border-slate-300 dark:border-slate-600"
            }`}
          >
            {ticket.discountPct > 0 ? `Descuento −${ticket.discountPct} %` : "Descuento"}
          </button>
        )}
      </div>

      <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto" data-testid="ticket-lines">
        {lines.length === 0 && <p className="py-4 text-center text-sm text-slate-500">Sin comanda. Toca un producto para añadirlo.</p>}
        {groups.map((g) => {
          const held = g.lines.filter(isHeld);
          return (
            <section key={String(g.course)} className="space-y-1.5">
              {showHeaders && (
                <div className="flex min-h-11 items-center justify-between gap-2 pt-1">
                  <h4 className="text-xs font-black uppercase tracking-wide text-slate-500">{g.label}</h4>
                  {held.length > 0 && g.course !== null && (
                    <button
                      type="button"
                      onClick={() => void run(() => repo.fireCourse(tableId, g.course as Course), `Marchan ${g.label.toLowerCase()}`)}
                      className="min-h-12 rounded-xl bg-sky-600 px-4 text-sm font-extrabold text-white hover:bg-sky-700"
                    >
                      Marchar {g.label.toLowerCase()} ({held.reduce((a, l) => a + l.qty, 0)})
                    </button>
                  )}
                </div>
              )}
              {g.lines.map((l) => {
                const st = lineState(l);
                const dead = l.voidReason !== null;
                const comp = l.compReason !== null;
                return (
                  <div
                    key={l.id}
                    data-testid="ticket-line"
                    className={`rounded-xl px-3 py-2 text-sm ${dead ? "bg-rose-50 dark:bg-rose-950/30" : "bg-slate-50 dark:bg-slate-800/60"}`}
                  >
                    <div className="flex min-h-12 items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className={`font-bold ${dead ? "line-through opacity-60" : ""}`}>
                          {l.qty}× {l.name}
                        </div>
                        {l.modifiers.length > 0 && <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">{modifiersLabel(l.modifiers)}</div>}
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs">
                          <span className={st.tone}>{st.text}</span>
                          {l.note && <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">{l.note}</span>}
                          {comp && <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">Invitación · {l.compReason}</span>}
                          {l.paidQty > 0 && <span className="rounded-md bg-slate-200 px-1.5 py-0.5 font-bold dark:bg-slate-700">Cobrado {l.paidQty}/{l.qty}</span>}
                          <AllergenChips allergens={l.allergens} />
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {l.status === "draft" ? (
                          <>
                            <button
                              type="button"
                              title="Cuándo sale"
                              aria-label={`Tiempo de ${l.name}: ${courseShort(l.course)}`}
                              onClick={() => {
                                const next = COURSE_CYCLE[(COURSE_CYCLE.indexOf(l.course) + 1) % COURSE_CYCLE.length];
                                void run(() => repo.setLineCourse(l.id, next));
                              }}
                              className="h-12 min-w-12 rounded-xl border border-sky-300 px-2 text-xs font-black text-sky-800 dark:border-sky-700 dark:text-sky-200"
                            >
                              {courseShort(l.course)}
                            </button>
                            <button type="button" onClick={() => onChangeQty(l, -1)} className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600" aria-label={`Quitar una ${l.name}`}>
                              <Minus className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => onChangeQty(l, 1)} className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600" aria-label={`Añadir una ${l.name}`}>
                              <Plus className="h-4 w-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            {l.status === "ready" && !l.servedAt && !dead && (
                              <button
                                type="button"
                                onClick={() => void run(() => repo.markLineServed(l.id))}
                                className="min-h-12 rounded-xl bg-emerald-600 px-3 text-sm font-extrabold text-white"
                              >
                                Servido
                              </button>
                            )}
                            {!dead && l.paidQty === 0 && (
                              <button
                                type="button"
                                aria-label={`Más opciones de ${l.name}`}
                                aria-expanded={menuFor === l.id}
                                onClick={() => setMenuFor(menuFor === l.id ? null : l.id)}
                                className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600"
                              >
                                <MoreHorizontal className="h-5 w-5" />
                              </button>
                            )}
                          </>
                        )}
                        <span className={`w-16 text-right font-black ${comp || dead ? "text-slate-400 line-through" : ""}`}>{formatEur(lineAmount(l))}</span>
                      </div>
                    </div>
                    {menuFor === l.id && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setMenuFor(null);
                            setAdjust({ line: l, action: comp ? "uncomp" : "comp" });
                          }}
                          className="min-h-12 flex-1 rounded-xl bg-emerald-100 px-3 text-sm font-extrabold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                        >
                          {comp ? "Quitar invitación" : "Invitar"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuFor(null);
                            setAdjust({ line: l, action: "void" });
                          }}
                          className="min-h-12 flex-1 rounded-xl bg-rose-100 px-3 text-sm font-extrabold text-rose-900 dark:bg-rose-950 dark:text-rose-200"
                        >
                          Anular
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>

      {totals && lines.length > 0 && (totals.compCents > 0 || totals.discountCents > 0 || totals.paidCents > 0) && (
        <dl className="mt-2 space-y-0.5 rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60" data-testid="ticket-totals">
          <div className="flex justify-between"><dt>Consumo</dt><dd className="font-bold">{formatEur(totals.grossCents)}</dd></div>
          {totals.compCents > 0 && <div className="flex justify-between text-emerald-700 dark:text-emerald-400"><dt>Invitado</dt><dd>{formatEur(totals.compCents)}</dd></div>}
          {totals.discountCents > 0 && (
            <div className="flex justify-between text-violet-700 dark:text-violet-300">
              <dt>Descuento {ticket!.discountPct} %{ticket!.discountReason ? ` · ${ticket!.discountReason}` : ""}</dt>
              <dd>−{formatEur(totals.discountCents)}</dd>
            </div>
          )}
          {totals.paidCents > 0 && <div className="flex justify-between"><dt>Ya cobrado</dt><dd>−{formatEur(totals.paidCents)}</dd></div>}
        </dl>
      )}

      {adjust && "line" in adjust && (
        <ReasonDialog
          title={adjust.action === "comp" ? `Invitar: ${adjust.line.name}` : adjust.action === "void" ? `Anular: ${adjust.line.name}` : `Quitar invitación: ${adjust.line.name}`}
          description={
            adjust.action === "void"
              ? "Sale de la cuenta y de cocina. Queda registrado con el motivo."
              : adjust.action === "comp"
                ? "Se queda en la comanda a 0 €. Queda registrado con el motivo."
                : "Vuelve a cobrarse."
          }
          confirmLabel={adjust.action === "comp" ? "Invitar" : adjust.action === "void" ? "Anular" : "Quitar invitación"}
          needsPin={!isManager}
          reasonRequired={adjust.action !== "uncomp"}
          quickReasons={adjust.action === "void" ? VOID_REASONS : COMP_REASONS}
          onCancel={() => setAdjust(null)}
          onConfirm={async ({ reason, managerPin }) => {
            const ok = await run(
              () => repo.adjustLine({ lineId: adjust.line.id, action: adjust.action, reason, managerPin }),
              adjust.action === "comp" ? "Invitación anotada" : adjust.action === "void" ? "Línea anulada" : "Invitación quitada",
            );
            if (ok) setAdjust(null);
            return ok;
          }}
        />
      )}
      {adjust && "discount" in adjust && ticket && (
        <ReasonDialog
          title="Descuento en la cuenta"
          description="Se aplica a todo lo que se cobra (no a lo invitado)."
          confirmLabel={discountPct === 0 ? "Quitar descuento" : `Aplicar −${discountPct} %`}
          needsPin={!isManager}
          reasonRequired={discountPct > 0}
          quickReasons={DISCOUNT_REASONS}
          onCancel={() => setAdjust(null)}
          onConfirm={async ({ reason, managerPin }) => {
            const ok = await run(() => repo.setDiscount({ tableId, pct: discountPct, reason, managerPin }), discountPct ? `Descuento del ${discountPct} %` : "Descuento quitado");
            if (ok) setAdjust(null);
            return ok;
          }}
        >
          <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Porcentaje">
            {[0, 5, 10, 15, 20, 25, 30, 50, 75, MAX_DISCOUNT_PCT].map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={discountPct === p}
                onClick={() => setDiscountPct(p)}
                className={`min-h-12 rounded-xl text-sm font-extrabold ${discountPct === p ? "bg-violet-600 text-white" : "bg-slate-100 dark:bg-slate-800"}`}
              >
                {p === 0 ? "Sin" : `${p} %`}
              </button>
            ))}
          </div>
        </ReasonDialog>
      )}
    </div>
  );
}
