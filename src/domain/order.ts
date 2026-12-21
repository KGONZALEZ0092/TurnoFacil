import type { Cents, Course, IsoDateTime, Ticket, TicketLine } from "./types";

/** Línea con los valores por defecto de los campos opcionales del modelo. */
export function makeLine(
  l: Pick<TicketLine, "id" | "menuItemId" | "name" | "priceCents" | "qty" | "station" | "status"> & Partial<TicketLine>,
): TicketLine {
  return {
    note: null,
    sentAt: null,
    readyAt: null,
    allergens: [],
    modifiers: [],
    course: null,
    firedAt: l.sentAt ?? null,
    servedAt: null,
    compReason: null,
    voidReason: null,
    paidQty: 0,
    ...l,
  };
}

export function makeTicket(t: Pick<Ticket, "id" | "tableId" | "openedAt"> & Partial<Ticket>): Ticket {
  return {
    waiterStaffId: null,
    lastSentAt: null,
    lines: [],
    guests: null,
    discountPct: 0,
    discountReason: null,
    paidCents: 0,
    ...t,
  };
}

export const COURSES: readonly { id: Course; label: string; short: string }[] = [
  { id: 1, label: "Primeros", short: "1º" },
  { id: 2, label: "Segundos", short: "2º" },
  { id: 3, label: "Postres", short: "Postre" },
];

/** Se cobra: ni anulada ni invitada. */
export const isBillable = (l: TicketLine) => l.voidReason === null && l.compReason === null;
/** Enviada pero esperando «Marchar» (no sale aún en cocina). */
export const isHeld = (l: TicketLine) => l.status !== "draft" && l.voidReason === null && l.firedAt === null;
/** Visible en cocina/barra: enviada, marchada y no anulada. */
export const isOnKds = (l: TicketLine) => l.status !== "draft" && l.voidReason === null && l.firedAt !== null;

/** Tiempo con el que sale la línea al enviarla: sin tiempo o primeros salen ya; el resto espera. */
export const firesOnSend = (course: Course | null) => course === null || course === 1;

export interface TicketTotals {
  /** Suma de lo cobrable (sin invitaciones ni anulaciones). */
  grossCents: Cents;
  compCents: Cents;
  discountCents: Cents;
  /** A pagar en total (bruto menos descuento). */
  dueCents: Cents;
  paidCents: Cents;
  remainingCents: Cents;
}

export const lineAmount = (l: TicketLine): Cents => l.priceCents * l.qty;

export function ticketTotals(t: Pick<Ticket, "lines" | "discountPct" | "paidCents">): TicketTotals {
  const live = t.lines.filter((l) => l.voidReason === null);
  const grossCents = live.filter((l) => l.compReason === null).reduce((a, l) => a + lineAmount(l), 0);
  const compCents = live.filter((l) => l.compReason !== null).reduce((a, l) => a + lineAmount(l), 0);
  const discountCents = Math.round((grossCents * Math.min(100, Math.max(0, t.discountPct))) / 100);
  const dueCents = grossCents - discountCents;
  const paidCents = Math.max(0, t.paidCents);
  return { grossCents, compCents, discountCents, dueCents, paidCents, remainingCents: Math.max(0, dueCents - paidCents) };
}

/** Importe (con el descuento de la comanda) de unas unidades concretas de líneas, para dividir la cuenta. */
export function partAmount(t: Pick<Ticket, "lines" | "discountPct">, parts: readonly { lineId: string; qty: number }[]): Cents {
  const gross = parts.reduce((a, p) => {
    const l = t.lines.find((x) => x.id === p.lineId);
    return l && isBillable(l) ? a + l.priceCents * p.qty : a;
  }, 0);
  return gross - Math.round((gross * Math.min(100, Math.max(0, t.discountPct))) / 100);
}

/** Valida unidades a cobrar por separado: líneas cobrables de la comanda y sin pasarse de lo pendiente. */
export function validateParts(t: Ticket, parts: readonly { lineId: string; qty: number }[]): string | null {
  if (parts.length === 0) return "Elige qué se cobra";
  for (const p of parts) {
    const l = t.lines.find((x) => x.id === p.lineId);
    if (!l || !isBillable(l)) return "Producto no válido para cobrar";
    if (!Number.isInteger(p.qty) || p.qty <= 0 || p.qty > l.qty - l.paidQty) return `No quedan tantas unidades de ${l.name} por cobrar`;
  }
  return null;
}

/** Hora con la que cuenta el semáforo de cocina: cuando se marchó (o se envió). */
export const kitchenStartedAt = (l: TicketLine): IsoDateTime | null => l.firedAt ?? l.sentAt;

export const MAX_DISCOUNT_PCT = 100;
export const MIN_ADJUST_REASON = 3;

export type CheckoutPart = { lines: { lineId: string; qty: number }[] } | { amountCents: Cents };

/**
 * Qué se cobra en un cobro (entero o parte de una cuenta dividida) y si con él se cierra la mesa.
 * Si se cobran las últimas unidades, el importe es exactamente lo pendiente (sin descuadres de redondeo).
 */
export function planCheckout(
  t: Ticket,
  part?: CheckoutPart,
): { ok: true; amountCents: Cents; lines: { lineId: string; qty: number }[]; closes: boolean } | { ok: false; error: string } {
  const { remainingCents } = ticketTotals(t);
  const unpaid = t.lines.filter((l) => isBillable(l) && l.qty > l.paidQty).map((l) => ({ lineId: l.id, qty: l.qty - l.paidQty }));
  if (!part) return { ok: true, amountCents: remainingCents, lines: unpaid, closes: true };
  if (remainingCents <= 0) return { ok: false, error: "No queda nada por cobrar" };
  if ("lines" in part) {
    const err = validateParts(t, part.lines);
    if (err) return { ok: false, error: err };
    const allLeft = unpaid.every((u) => part.lines.filter((p) => p.lineId === u.lineId).reduce((a, p) => a + p.qty, 0) === u.qty);
    const amount = allLeft ? remainingCents : Math.min(remainingCents, partAmount(t, part.lines));
    return { ok: true, amountCents: amount, lines: part.lines.map((p) => ({ ...p })), closes: amount >= remainingCents };
  }
  const amount = Math.round(part.amountCents);
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: "Importe no válido" };
  if (amount > remainingCents) return { ok: false, error: "Es más de lo que queda por cobrar" };
  return { ok: true, amountCents: amount, lines: amount === remainingCents ? unpaid : [], closes: amount === remainingCents };
}

/** Partes iguales: importes de cada comensal (los céntimos sobrantes, en los primeros). */
export function equalShares(totalCents: Cents, people: number): Cents[] {
  const n = Math.max(1, Math.floor(people));
  const base = Math.floor(totalCents / n);
  return Array.from({ length: n }, (_, i) => base + (i < totalCents - base * n ? 1 : 0));
}
