import type { Cents, PayMethod, Payment, TicketLine, CashSummary } from "./types";

/** Suma de lo que se cobra: sin invitaciones ni anulaciones (sin descuento de comanda; ver `ticketTotals`). */
export const linesSubtotal = (lines: readonly TicketLine[]): Cents =>
  lines.reduce((acc, l) => (l.voidReason === null && l.compReason === null ? acc + l.priceCents * l.qty : acc), 0);

export const hasOpenLines = (lines: readonly TicketLine[]): boolean => lines.length > 0;

export interface SettlementInput {
  method: PayMethod;
  subtotalCents: Cents;
  tipCents: Cents;
  /** Solo en pago mixto: parte cobrada con tarjeta. */
  cardCents?: Cents;
  /** Efectivo entregado por el cliente (cash/mixed). */
  cashGivenCents?: Cents;
}

export interface Settlement {
  totalCents: Cents;
  /** Lo que queda por cobrar (0 si está saldado). */
  remainingCents: Cents;
  /** Cambio a devolver en efectivo. */
  changeCents: Cents;
  settled: boolean;
  /** Reparto efectivo que se registra en caja (el cambio ya descontado). */
  cardCents: Cents;
  cashCents: Cents;
}

/** Calcula si un cobro está saldado y cómo se reparte entre tarjeta y efectivo. */
export function computeSettlement(input: SettlementInput): Settlement {
  const totalCents = Math.max(0, input.subtotalCents) + Math.max(0, input.tipCents);
  const cashGiven = Math.max(0, input.cashGivenCents ?? 0);

  if (input.method === "card") {
    return { totalCents, remainingCents: 0, changeCents: 0, settled: totalCents > 0, cardCents: totalCents, cashCents: 0 };
  }

  const card = input.method === "mixed" ? Math.min(Math.max(0, input.cardCents ?? 0), totalCents) : 0;
  const paid = card + cashGiven;
  const remainingCents = Math.max(0, totalCents - paid);
  const changeCents = Math.max(0, paid - totalCents);
  return {
    totalCents,
    remainingCents,
    changeCents,
    settled: remainingCents === 0 && totalCents > 0,
    cardCents: card,
    cashCents: totalCents - card,
  };
}

export function summarizePayments(payments: readonly Payment[]): CashSummary {
  const sum = payments.reduce<CashSummary>(
    (acc, p) => ({
      cashCents: acc.cashCents + p.cashCents,
      cardCents: acc.cardCents + p.cardCents,
      tipsCents: acc.tipsCents + p.tipCents,
      closedTables: 0,
    }),
    { cashCents: 0, cardCents: 0, tipsCents: 0, closedTables: 0 },
  );
  // Una cuenta dividida son varios cobros de la misma comanda: cuenta como una mesa.
  const tickets = new Set(payments.map((p) => p.ticketId ?? p.id));
  return { ...sum, closedTables: tickets.size };
}
