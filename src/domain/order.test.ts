import { describe, expect, it } from "vitest";
import { resolveModifiers, validateModifierGroups } from "./menu";
import { equalShares, isOnKds, makeLine, makeTicket, planCheckout, ticketTotals } from "./order";
import type { MenuItem } from "./types";

const burger: MenuItem = {
  id: "f5", name: "Hamburguesa", category: "food", priceCents: 1290, station: "kitchen", active: true, sortOrder: 0,
  allergens: ["gluten"], course: 2,
  modifierGroups: [
    { id: "punto", name: "Punto", min: 1, max: 1, options: [{ id: "poco", name: "Poco hecha", priceCents: 0 }, { id: "hecha", name: "Hecha", priceCents: 0 }] },
    { id: "extras", name: "Extras", min: 0, max: 2, options: [{ id: "queso", name: "Queso", priceCents: 100 }, { id: "bacon", name: "Bacon", priceCents: 150 }] },
  ],
};

describe("opciones y extras", () => {
  it("suma los extras al precio y respeta el orden de la carta", () => {
    const r = resolveModifiers(burger, [{ groupId: "extras", optionId: "bacon" }, { groupId: "punto", optionId: "poco" }, { groupId: "extras", optionId: "queso" }]);
    expect(r.ok && r.unitPriceCents).toBe(1290 + 250);
    expect(r.ok && r.modifiers.map((m) => m.name)).toEqual(["Poco hecha", "Queso", "Bacon"]);
  });
  it("exige lo obligatorio y no deja pasarse del máximo ni inventar opciones", () => {
    expect(resolveModifiers(burger, []).ok).toBe(false);
    expect(resolveModifiers(burger, [{ groupId: "punto", optionId: "poco" }, { groupId: "punto", optionId: "hecha" }]).ok).toBe(false);
    expect(resolveModifiers(burger, [{ groupId: "punto", optionId: "crudo" }]).ok).toBe(false);
  });
  it("valida los grupos al editar la carta", () => {
    expect(validateModifierGroups(burger.modifierGroups)).toBeNull();
    expect(validateModifierGroups([{ id: "g", name: "", min: 0, max: 1, options: [] }])).not.toBeNull();
    expect(validateModifierGroups([{ id: "g", name: "Tamaño", min: 2, max: 1, options: [{ id: "a", name: "A", priceCents: 0 }] }])).not.toBeNull();
  });
});

const line = (over: Partial<Parameters<typeof makeLine>[0]> & { id: string }) =>
  makeLine({ menuItemId: null, name: "X", priceCents: 1000, qty: 1, station: "kitchen", status: "sent", sentAt: "2026-12-20T20:00:00Z", ...over });

describe("comanda: totales, invitaciones y cuenta dividida", () => {
  const t = makeTicket({
    id: "t", tableId: "m1", openedAt: "2026-12-20T19:00:00Z", discountPct: 10,
    lines: [
      line({ id: "a", priceCents: 1000, qty: 3 }),
      line({ id: "b", priceCents: 500, qty: 1, compReason: "invita la casa" }),
      line({ id: "c", priceCents: 800, qty: 1, voidReason: "se quemó" }),
    ],
  });

  it("las invitaciones y anulaciones no se cobran; el descuento se aplica al resto", () => {
    expect(ticketTotals(t)).toMatchObject({ grossCents: 3000, compCents: 500, discountCents: 300, dueCents: 2700, remainingCents: 2700 });
  });

  it("cobrar unas unidades deja el resto pendiente y el último pago cuadra exacto", () => {
    const first = planCheckout(t, { lines: [{ lineId: "a", qty: 1 }] });
    expect(first).toMatchObject({ ok: true, amountCents: 900, closes: false });
    const after = { ...t, paidCents: 900, lines: t.lines.map((l) => (l.id === "a" ? { ...l, paidQty: 1 } : l)) };
    expect(planCheckout(after, { lines: [{ lineId: "a", qty: 2 }] })).toMatchObject({ ok: true, amountCents: 1800, closes: true });
    expect(planCheckout(after, { lines: [{ lineId: "a", qty: 3 }] }).ok).toBe(false);
    expect(planCheckout(after, { lines: [{ lineId: "b", qty: 1 }] }).ok).toBe(false);
  });

  it("por importe: no deja cobrar más de lo pendiente; partes iguales reparten los céntimos", () => {
    expect(planCheckout(t, { amountCents: 2701 }).ok).toBe(false);
    expect(planCheckout(t, { amountCents: 2700 })).toMatchObject({ ok: true, closes: true });
    expect(equalShares(1000, 3)).toEqual([334, 333, 333]);
    expect(equalShares(1000, 3).reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it("lo que espera a «Marchar» no sale en cocina", () => {
    expect(isOnKds(line({ id: "x", course: 2, firedAt: null }))).toBe(false);
    expect(isOnKds(line({ id: "y", course: 1 }))).toBe(true);
  });
});

import { computeStats } from "./stats";
import type { ClosedOrder, Payment } from "./types";

describe("estadísticas", () => {
  const pay = (id: string, ticketId: string, sub: number, at: string, tip = 0) =>
    ({ id, ticketId, subtotalCents: sub, tipCents: tip, paidAt: at, staffId: null }) as unknown as Payment;
  const lines = [
    line({ id: "a", name: "Caña", priceCents: 260, qty: 4, station: "bar", sentAt: "2026-12-20T20:00:00Z", readyAt: "2026-12-20T20:02:00Z" }),
    line({ id: "b", name: "Bravas", priceCents: 750, qty: 1, sentAt: "2026-12-20T20:00:00Z", readyAt: "2026-12-20T20:12:00Z" }),
    line({ id: "c", name: "Croquetas", priceCents: 900, qty: 1, compReason: "casa" }),
    line({ id: "d", name: "Pulpo", priceCents: 1650, qty: 1, voidReason: "error" }),
  ];
  // Cuenta dividida en dos cobros de la misma comanda + otra mesa.
  const orders: ClosedOrder[] = [
    { payment: pay("p1", "t1", 900, "2026-12-20T21:10:00Z", 100), lines, openedAt: null, waiterStaffId: "s1", guests: 2, discountPct: 0 },
    { payment: pay("p2", "t1", 890, "2026-12-20T21:12:00Z"), lines, openedAt: null, waiterStaffId: "s1", guests: 2, discountPct: 0 },
    { payment: pay("p3", "t2", 520, "2026-12-20T22:00:00Z"), lines: [line({ id: "e", name: "Caña", priceCents: 260, qty: 2, station: "bar" })], openedAt: null, waiterStaffId: "s2", guests: null },
  ];
  it("cuenta cada comanda una vez y suma ventas, ticket medio y por comensal", () => {
    const s = computeStats(orders);
    expect(s).toMatchObject({ salesCents: 2310, tipsCents: 100, tickets: 2, avgTicketCents: 1155, guests: 2, avgPerGuestCents: 895 });
    expect(s.topProducts[0]).toEqual({ name: "Caña", qty: 6, revenueCents: 1560 });
    expect(s.topProducts.find((p) => p.name === "Pulpo")).toBeUndefined();
    expect(s.comps).toEqual({ count: 1, cents: 900 });
    expect(s.voids).toEqual({ count: 1, cents: 1650 });
    expect(s.prepMinutes).toEqual({ bar: 2, kitchen: 12 });
    expect(s.byWaiter.map((w) => [w.staffId, w.tickets])).toEqual([["s1", 1], ["s2", 1]]);
    expect(s.byHour.reduce((a, b) => a + b, 0)).toBe(2310);
  });
});
