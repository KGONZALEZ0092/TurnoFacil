import { useMemo, useState } from "react";
import { formatEur } from "../../domain/money";
import { addDays } from "../../domain/rota";
import { computeStats } from "../../domain/stats";
import type { ClosedOrder, Staff } from "../../domain/types";
import { useRepoQuery } from "../../repositories/react";
import { dayStart, serviceDay } from "../orders/OrderHistory";
import { card, tabBtn } from "../team/ui";

type Preset = "today" | "yesterday" | "7d" | "30d";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "today", label: "Hoy" },
  { id: "yesterday", label: "Ayer" },
  { id: "7d", label: "7 días" },
  { id: "30d", label: "30 días" },
];

/** Rango por días de servicio (05:00 a 05:00). */
const fmtMin = (m: number) => m.toLocaleString("es-ES", { maximumFractionDigits: 1 });

export function statsRange(preset: Preset, now: Date): { from: string; to: string } {
  const today = serviceDay(now);
  const first = { today, yesterday: addDays(today, -1), "7d": addDays(today, -6), "30d": addDays(today, -29) }[preset];
  const last = preset === "yesterday" ? addDays(today, -1) : today;
  return { from: dayStart(first).toISOString(), to: new Date(dayStart(addDays(last, 1)).getTime() - 1).toISOString() };
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className={card}>
      <div className="text-xs font-bold text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-black tabular-nums">{value}</div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

/** Estadísticas (solo gerente): ventas, ticket medio, lo más vendido, horas punta, camareros y tiempos de cocina. */
export function StatsPanel({ staff }: { staff: Staff[] }) {
  const [preset, setPreset] = useState<Preset>("today");
  const range = statsRange(preset, new Date());
  const { data: orders, loading } = useRepoQuery(["payments"], (r) => r.listClosedOrders(range), [] as ClosedOrder[], [range.from, range.to]);
  const s = useMemo(() => computeStats(orders), [orders]);
  const name = (id: string | null) => staff.find((x) => x.id === id)?.fullName ?? "Sin asignar";

  // Horas con actividad (y las de alrededor) para que el gráfico no sea casi todo vacío.
  const hours = s.byHour.map((c, h) => ({ h, c })).filter((x) => x.c > 0);
  const firstH = hours.length ? Math.max(0, hours[0].h - 1) : 12;
  const lastH = hours.length ? Math.min(23, hours[hours.length - 1].h + 1) : 23;
  const shown = s.byHour.slice(firstH, lastH + 1).map((c, i) => ({ h: firstH + i, c }));
  const maxHour = Math.max(1, ...shown.map((x) => x.c));
  const peak = hours.length ? hours.reduce((a, b) => (b.c > a.c ? b : a)) : null;
  const maxQty = Math.max(1, ...s.topProducts.map((p) => p.qty));

  return (
    <div className="space-y-4" data-testid="stats">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Periodo">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => setPreset(p.id)} className={tabBtn(preset === p.id)}>
            {p.label}
          </button>
        ))}
      </div>

      {loading && orders.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">Cargando…</p>
      ) : s.tickets === 0 ? (
        <p className={`${card} text-center text-sm text-slate-500`}>Todavía no hay cobros en este periodo.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Kpi label="Ventas" value={formatEur(s.salesCents)} hint="sin propinas" />
            <Kpi label="Mesas cobradas" value={String(s.tickets)} />
            <Kpi label="Ticket medio" value={formatEur(s.avgTicketCents)} />
            <Kpi label="Por comensal" value={s.avgPerGuestCents === null ? "—" : formatEur(s.avgPerGuestCents)} hint={s.guests ? `${s.guests} comensales` : "anota los pax en la mesa"} />
            <Kpi label="Propinas" value={formatEur(s.tipsCents)} />
          </div>

          <section className={card} aria-labelledby="stats-hours">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="stats-hours" className="text-sm font-extrabold">Ventas por hora</h3>
              {peak && <p className="text-xs text-slate-500">Hora punta: {peak.h}:00–{peak.h + 1}:00 · {formatEur(peak.c)}</p>}
            </div>
            <div className="mt-3 flex h-40 items-end gap-1" role="img" aria-label={`Ventas por hora. Hora punta ${peak?.h ?? ""}:00`}>
              {shown.map(({ h, c }) => (
                <div key={h} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${h}:00 · ${formatEur(c)}`}>
                  <div className={`w-full rounded-t-md ${peak?.h === h ? "bg-emerald-600" : "bg-emerald-300 dark:bg-emerald-700"}`} style={{ height: `${(c / maxHour) * 100}%`, minHeight: c ? 3 : 0 }} />
                  <span className="text-[10px] tabular-nums text-slate-500">{h}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <section className={card} aria-labelledby="stats-top">
              <h3 id="stats-top" className="text-sm font-extrabold">Lo más vendido</h3>
              <ol className="mt-2 space-y-1.5" data-testid="stats-top">
                {s.topProducts.map((p, i) => (
                  <li key={p.name} className="text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="truncate font-bold">{i + 1}. {p.name}</span>
                      <span className="shrink-0 tabular-nums text-slate-500">{p.qty} · {formatEur(p.revenueCents)}</span>
                    </div>
                    <div className="mt-0.5 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-1.5 rounded-full bg-sky-500" style={{ width: `${(p.qty / maxQty) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <div className="space-y-4">
              <section className={card} aria-labelledby="stats-waiters">
                <h3 id="stats-waiters" className="text-sm font-extrabold">Por camarero</h3>
                <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
                  {s.byWaiter.map((w) => (
                    <li key={w.staffId ?? "none"} className="flex justify-between gap-2 py-1.5">
                      <span className="font-bold">{name(w.staffId)}</span>
                      <span className="tabular-nums text-slate-500">{w.tickets} {w.tickets === 1 ? "mesa" : "mesas"} · <b className="text-slate-900 dark:text-slate-100">{formatEur(w.salesCents)}</b></span>
                    </li>
                  ))}
                </ul>
              </section>
              <section className={card} aria-labelledby="stats-kitchen">
                <h3 id="stats-kitchen" className="text-sm font-extrabold">Tiempo medio hasta «Lista»</h3>
                <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                  <div><span className="text-slate-500">Cocina</span><div className="text-xl font-black">{s.prepMinutes.kitchen === null ? "—" : `${fmtMin(s.prepMinutes.kitchen)} min`}</div></div>
                  <div><span className="text-slate-500">Barra</span><div className="text-xl font-black">{s.prepMinutes.bar === null ? "—" : `${fmtMin(s.prepMinutes.bar)} min`}</div></div>
                </div>
              </section>
              <section className={card} aria-labelledby="stats-adjust">
                <h3 id="stats-adjust" className="text-sm font-extrabold">Invitaciones, anulaciones y descuentos</h3>
                <dl className="mt-2 space-y-1 text-sm">
                  <div className="flex justify-between"><dt>Invitado</dt><dd className="tabular-nums">{s.comps.count} uds · {formatEur(s.comps.cents)}</dd></div>
                  <div className="flex justify-between"><dt>Anulado</dt><dd className="tabular-nums">{s.voids.count} uds · {formatEur(s.voids.cents)}</dd></div>
                  <div className="flex justify-between"><dt>Descuentos</dt><dd className="tabular-nums">{formatEur(s.discountCents)}</dd></div>
                </dl>
                <p className="mt-1 text-xs text-slate-500">El detalle (quién y por qué) está en Pedidos.</p>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
