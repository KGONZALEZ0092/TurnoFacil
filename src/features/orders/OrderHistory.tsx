import { useMemo, useState } from "react";
import { Printer, Search, X } from "lucide-react";
import {
  addDays,
  buildReceipt,
  formatEur,
  parseLocalDate,
  paymentReference,
  toLocalDate,
  type ClosedOrder,
  type Restaurant,
  type Staff,
} from "../../domain";
import { useRepoQuery } from "../../repositories/react";
import { ReceiptDialog } from "../receipt/ReceiptDialog";
import { bigBtn, card, hhmm, shortDate, tabBtn } from "../team/ui";

type Preset = "today" | "yesterday" | "week";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "today", label: "Hoy" },
  { id: "yesterday", label: "Ayer" },
  { id: "week", label: "Últimos 7 días" },
];
const METHOD_LABEL = { cash: "Efectivo", card: "Tarjeta", mixed: "Mixto" } as const;
const METHOD_TONE = {
  cash: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  card: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  mixed: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
} as const;

/** Un día de servicio va de 05:00 a 05:00 (lo cobrado de madrugada cuenta para la noche anterior). */
const DAY_START_HOUR = 5;
export function serviceDay(now: Date): string {
  return toLocalDate(new Date(now.getTime() - DAY_START_HOUR * 3_600_000));
}
export function dayStart(date: string): Date {
  const d = parseLocalDate(date);
  d.setHours(DAY_START_HOUR);
  return d;
}
export function historyRange(preset: Preset, now: Date): { from: string; to: string } {
  const today = serviceDay(now);
  const first = preset === "today" ? today : preset === "yesterday" ? addDays(today, -1) : addDays(today, -6);
  const last = preset === "yesterday" ? addDays(today, -1) : today;
  return { from: dayStart(first).toISOString(), to: new Date(dayStart(addDays(last, 1)).getTime() - 1).toISOString() };
}

/** Histórico de pedidos cobrados (solo gerente): revisar qué se pidió y reimprimir el ticket. */
export function OrderHistory({ restaurant, staff }: { restaurant: Restaurant | null; staff: Staff[] }) {
  const [preset, setPreset] = useState<Preset>("today");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  // El rango se fija por día (no por minuto) para que la consulta sea estable y quepa en la caché offline.
  const range = historyRange(preset, new Date());
  const { data: orders, loading } = useRepoQuery(
    ["payments"],
    (r) => r.listClosedOrders(range),
    [] as ClosedOrder[],
    [range.from, range.to],
  );
  const name = useMemo(() => new Map(staff.map((s) => [s.id, s.fullName])), [staff]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.payment.tableLabel.toLowerCase().includes(q) ||
        (name.get(o.waiterStaffId ?? "") ?? "").toLowerCase().includes(q) ||
        paymentReference(o.payment.id).toLowerCase().includes(q) ||
        o.lines.some((l) => l.name.toLowerCase().includes(q)),
    );
  }, [orders, query, name]);
  const total = filtered.reduce((a, o) => a + o.payment.totalCents, 0);
  const selected = filtered.find((o) => o.payment.id === selectedId) ?? null;

  const receipt = selected
    ? buildReceipt({
        kind: "copy",
        restaurantName: restaurant?.name ?? "",
        tableLabel: selected.payment.tableLabel,
        waiterName: name.get(selected.waiterStaffId ?? "") ?? null,
        at: selected.payment.paidAt,
        lines: selected.lines,
        subtotalCents: selected.payment.subtotalCents,
        payment: selected.payment,
        reference: paymentReference(selected.payment.id),
      })
    : null;

  return (
    <div className="space-y-4">
      <div className={`${card} space-y-3`}>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={tabBtn(preset === p.id)}
              onClick={() => {
                setPreset(p.id);
                setSelectedId(null);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="flex min-h-12 items-center gap-2 rounded-2xl border border-slate-200 px-3 dark:border-slate-700 dark:bg-slate-800">
          <Search className="h-5 w-5 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar mesa, camarero, producto o referencia"
            className="min-h-12 flex-1 bg-transparent text-base outline-none"
            aria-label="Buscar pedido"
          />
        </label>
        <p className="text-sm font-bold text-slate-600 dark:text-slate-300" data-testid="orders-summary">
          {filtered.length} {filtered.length === 1 ? "pedido" : "pedidos"} · {formatEur(total)}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <ul className="space-y-2" data-testid="orders-list">
          {loading && orders.length === 0 && <li className={card}>Cargando…</li>}
          {!loading && filtered.length === 0 && <li className={`${card} text-sm text-slate-500`}>No hay pedidos cobrados en estas fechas.</li>}
          {filtered.map((o) => {
            const items = o.lines.reduce((a, l) => a + l.qty, 0);
            const active = o.payment.id === selectedId;
            return (
              <li key={o.payment.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(active ? null : o.payment.id)}
                  className={`${card} flex min-h-16 w-full items-center gap-3 text-left transition ${active ? "ring-2 ring-emerald-500" : "hover:border-slate-300"}`}
                >
                  <div className="w-14 shrink-0">
                    <p className="text-base font-extrabold tabular-nums">{hhmm(o.payment.paidAt)}</p>
                    {preset !== "today" && <p className="text-xs text-slate-500">{shortDate(o.payment.paidAt)}</p>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-extrabold">Mesa {o.payment.tableLabel}</p>
                    <p className="truncate text-xs text-slate-500">
                      {name.get(o.waiterStaffId ?? "") ?? "—"} · {items} {items === 1 ? "producto" : "productos"}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-lg px-2 py-1 text-xs font-extrabold ${METHOD_TONE[o.payment.method]}`}>
                    {METHOD_LABEL[o.payment.method]}
                  </span>
                  <span className="w-20 shrink-0 text-right text-base font-extrabold tabular-nums">{formatEur(o.payment.totalCents)}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {selected && (
          <aside className={`${card} h-fit space-y-3 lg:sticky lg:top-20`} data-testid="order-detail">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold">Mesa {selected.payment.tableLabel}</h3>
                <p className="text-sm text-slate-500">
                  Cobrado {shortDate(selected.payment.paidAt)} a las {hhmm(selected.payment.paidAt)} · Ref. {paymentReference(selected.payment.id)}
                </p>
                {selected.openedAt && <p className="text-xs text-slate-500">Mesa abierta a las {hhmm(selected.openedAt)}</p>}
              </div>
              <button type="button" className={bigBtn()} onClick={() => setSelectedId(null)} aria-label="Cerrar detalle">
                <X className="h-5 w-5" />
              </button>
            </div>
            {selected.lines.length === 0 ? (
              <p className="text-sm text-slate-500">Este cobro no tiene el detalle de productos.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {selected.lines.map((l) => (
                  <li key={l.id} className="flex justify-between gap-2 py-2">
                    <span>
                      <b>{l.qty}×</b> {l.name}
                      {l.note && <span className="block text-xs text-amber-700 dark:text-amber-400">{l.note}</span>}
                    </span>
                    <span className="font-bold tabular-nums">{formatEur(l.priceCents * l.qty)}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
              <div className="flex justify-between">
                <dt>Consumo</dt>
                <dd className="font-bold">{formatEur(selected.payment.subtotalCents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Propina</dt>
                <dd className="font-bold">{formatEur(selected.payment.tipCents)}</dd>
              </div>
              <div className="flex justify-between text-base">
                <dt className="font-extrabold">Total</dt>
                <dd className="font-extrabold">{formatEur(selected.payment.totalCents)}</dd>
              </div>
              <div className="flex justify-between text-xs text-slate-500">
                <dt>{METHOD_LABEL[selected.payment.method]}</dt>
                <dd>
                  Tarjeta {formatEur(selected.payment.cardCents)} · Efectivo {formatEur(selected.payment.cashCents)}
                </dd>
              </div>
            </dl>
            <button type="button" className={`${bigBtn("primary")} min-h-14 w-full text-base`} onClick={() => setPrinting(true)}>
              <Printer className="h-5 w-5" /> Reimprimir ticket
            </button>
          </aside>
        )}
      </div>

      {printing && receipt && <ReceiptDialog data={receipt} onClose={() => setPrinting(false)} />}
    </div>
  );
}
