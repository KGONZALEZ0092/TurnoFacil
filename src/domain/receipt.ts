/**
 * Ticket impreso (pre-cuenta o copia de un cobro). Es un comprobante interno: no es una factura
 * ni sustituye a Veri*factu / TicketBAI.
 */
import { linesSubtotal } from "./checkout";
import { modifiersLabel } from "./menu";
import type { Cents, Payment, TicketLine } from "./types";

export const RECEIPT_DISCLAIMER = "Comprobante interno. No es una factura ni un documento fiscal.";

export interface ReceiptLine {
  name: string;
  qty: number;
  unitCents: Cents;
  totalCents: Cents;
}

/** Agrupa las líneas iguales (mismo producto y precio) para que el ticket sea corto. */
export function receiptLines(lines: readonly TicketLine[]): ReceiptLine[] {
  const out: ReceiptLine[] = [];
  for (const l of lines) {
    // Lo anulado no aparece; lo invitado sale a 0 € para que el cliente lo vea.
    if (l.qty <= 0 || l.voidReason !== null) continue;
    const comp = l.compReason !== null;
    const name = `${l.name}${l.modifiers.length ? ` (${modifiersLabel(l.modifiers)})` : ""}${comp ? " · invitación" : ""}`;
    const unit = comp ? 0 : l.priceCents;
    const same = out.find((r) => r.name === name && r.unitCents === unit);
    if (same) {
      same.qty += l.qty;
      same.totalCents += unit * l.qty;
    } else {
      out.push({ name, qty: l.qty, unitCents: unit, totalCents: unit * l.qty });
    }
  }
  return out;
}

export interface ReceiptData {
  kind: "prebill" | "copy";
  restaurantName: string;
  tableLabel: string;
  waiterName: string | null;
  at: string;
  lines: ReceiptLine[];
  subtotalCents: Cents;
  /** Solo en la copia de un cobro. */
  payment: Pick<Payment, "method" | "tipCents" | "cardCents" | "cashCents" | "totalCents"> | null;
  /** Referencia corta para encontrar el cobro en el histórico. */
  reference: string | null;
}

export function buildReceipt(input: Omit<ReceiptData, "lines" | "subtotalCents"> & { lines: readonly TicketLine[]; subtotalCents?: Cents }): ReceiptData {
  return {
    ...input,
    lines: receiptLines(input.lines),
    subtotalCents: input.subtotalCents ?? linesSubtotal(input.lines),
  };
}

/** Referencia corta y legible de un cobro (últimos 6 caracteres del id, en mayúsculas). */
export const paymentReference = (paymentId: string) => paymentId.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase();
