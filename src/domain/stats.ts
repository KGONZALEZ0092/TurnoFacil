/**
 * Estadísticas del local a partir de los cobros (histórico de pedidos). Lógica pura.
 * Una cuenta dividida son varios cobros de la misma comanda: los productos se cuentan una vez.
 */
import { isBillable, kitchenStartedAt } from "./order";
import type { Cents, ClosedOrder, Id, Station } from "./types";

export interface ProductStat {
  name: string;
  qty: number;
  revenueCents: Cents;
}

export interface SalesStats {
  salesCents: Cents;
  tipsCents: Cents;
  tickets: number;
  avgTicketCents: Cents;
  guests: number;
  /** Gasto medio por comensal (solo comandas con comensales anotados). */
  avgPerGuestCents: Cents | null;
  topProducts: ProductStat[];
  /** Ventas por hora del día (0–23, hora local). */
  byHour: Cents[];
  byWaiter: { staffId: Id | null; salesCents: Cents; tickets: number }[];
  /** Minutos medios desde que se marcha hasta «Lista», por estación. */
  prepMinutes: Record<Station, number | null>;
  comps: { count: number; cents: Cents };
  voids: { count: number; cents: Cents };
  discountCents: Cents;
}

const round = (n: number) => Math.round(n);

export function computeStats(orders: readonly ClosedOrder[], topN = 10): SalesStats {
  const byHour = Array.from({ length: 24 }, () => 0);
  const waiters = new Map<Id | null, { salesCents: number; tickets: Set<string> }>();
  let salesCents = 0;
  let tipsCents = 0;

  // Por comanda (agrupando los cobros de una cuenta dividida).
  const tickets = new Map<string, ClosedOrder & { sales: number }>();
  for (const o of orders) {
    const p = o.payment;
    salesCents += p.subtotalCents;
    tipsCents += p.tipCents;
    byHour[new Date(p.paidAt).getHours()] += p.subtotalCents;
    const key = p.ticketId ?? p.id;
    const w = waiters.get(o.waiterStaffId) ?? { salesCents: 0, tickets: new Set<string>() };
    w.salesCents += p.subtotalCents;
    w.tickets.add(key);
    waiters.set(o.waiterStaffId, w);
    const t = tickets.get(key);
    if (t) t.sales += p.subtotalCents;
    else tickets.set(key, { ...o, sales: p.subtotalCents });
  }

  const products = new Map<string, ProductStat>();
  const prep: Record<Station, number[]> = { bar: [], kitchen: [] };
  let guests = 0;
  let guestSales = 0;
  const comps = { count: 0, cents: 0 };
  const voids = { count: 0, cents: 0 };
  let discountCents = 0;
  for (const t of tickets.values()) {
    if (t.guests) {
      guests += t.guests;
      guestSales += t.sales;
    }
    let gross = 0;
    for (const l of t.lines) {
      const amount = l.priceCents * l.qty;
      if (l.voidReason !== null) {
        voids.count += l.qty;
        voids.cents += amount;
        continue;
      }
      if (l.compReason !== null) {
        comps.count += l.qty;
        comps.cents += amount;
      }
      if (isBillable(l)) gross += amount;
      const ps = products.get(l.name) ?? { name: l.name, qty: 0, revenueCents: 0 };
      ps.qty += l.qty;
      if (isBillable(l)) ps.revenueCents += amount;
      products.set(l.name, ps);
      const start = kitchenStartedAt(l);
      if (l.readyAt && start && l.sentAt) {
        const min = (Date.parse(l.readyAt) - Date.parse(start)) / 60_000;
        if (min >= 0 && min < 240) prep[l.station].push(min);
      }
    }
    discountCents += round((gross * (t.discountPct ?? 0)) / 100);
  }

  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return {
    salesCents,
    tipsCents,
    tickets: tickets.size,
    avgTicketCents: tickets.size ? round(salesCents / tickets.size) : 0,
    guests,
    avgPerGuestCents: guests ? round(guestSales / guests) : null,
    topProducts: [...products.values()].sort((a, b) => b.qty - a.qty || b.revenueCents - a.revenueCents).slice(0, topN),
    byHour,
    byWaiter: [...waiters.entries()]
      .map(([staffId, w]) => ({ staffId, salesCents: w.salesCents, tickets: w.tickets.size }))
      .sort((a, b) => b.salesCents - a.salesCents),
    prepMinutes: { bar: avg(prep.bar), kitchen: avg(prep.kitchen) },
    comps,
    voids,
    discountCents,
  };
}
