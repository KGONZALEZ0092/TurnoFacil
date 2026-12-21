import { describe, expect, it } from "vitest";
import { computeSettlement, summarizePayments } from "./checkout";
import { normalizeElement } from "./floor";
import { kdsSeverity } from "./kds";
import { formatEur, parseEurToCents } from "./money";
import { distributeTips } from "./tips";
import { clockStateOf, workedHoursByStaff } from "./timeTracking";
import { formatActivationCode, isWeakPin, normalizeActivationCode, validateOnboardingInput } from "./onboarding";
import type { FloorElement, Payment, TimeEntry } from "./types";

describe("money", () => {
  it("formatea y parsea euros con coma", () => {
    expect(formatEur(1234)).toBe("12,34 €");
    expect(parseEurToCents("12,5")).toBe(1250);
    expect(parseEurToCents("-3")).toBe(0);
    expect(parseEurToCents("abc")).toBe(0);
  });
});

describe("computeSettlement", () => {
  it("tarjeta: siempre saldado por el total", () => {
    expect(computeSettlement({ method: "card", subtotalCents: 1000, tipCents: 100 })).toMatchObject({
      totalCents: 1100, settled: true, cardCents: 1100, cashCents: 0,
    });
  });
  it("efectivo: calcula el cambio y registra solo el total en caja", () => {
    expect(computeSettlement({ method: "cash", subtotalCents: 1270, tipCents: 0, cashGivenCents: 2000 })).toMatchObject({
      settled: true, changeCents: 730, cashCents: 1270, cardCents: 0,
    });
  });
  it("efectivo insuficiente: no saldado", () => {
    expect(computeSettlement({ method: "cash", subtotalCents: 1270, tipCents: 0, cashGivenCents: 1000 })).toMatchObject({
      settled: false, remainingCents: 270,
    });
  });
  it("mixto: tarjeta + efectivo, el resto en efectivo", () => {
    expect(computeSettlement({ method: "mixed", subtotalCents: 1270, tipCents: 130, cardCents: 1000, cashGivenCents: 500 })).toMatchObject({
      totalCents: 1400, settled: true, changeCents: 100, cardCents: 1000, cashCents: 400,
    });
  });
  it("mesa a cero no se puede cobrar", () => {
    expect(computeSettlement({ method: "card", subtotalCents: 0, tipCents: 0 }).settled).toBe(false);
  });
});

describe("summarizePayments", () => {
  it("suma efectivo, tarjeta, propinas y mesas", () => {
    let n = 0;
    const p = (cash: number, card: number, tip: number) => ({ id: `p${++n}`, ticketId: `t${n}`, cashCents: cash, cardCents: card, tipCents: tip }) as Payment;
    expect(summarizePayments([p(1900, 0, 100), p(0, 2650, 200)])).toEqual({ cashCents: 1900, cardCents: 2650, tipsCents: 300, closedTables: 2 });
  });
});

describe("distributeTips", () => {
  const staff = (id: string, weight = 1) => ({ id, weight });
  it("reparte por horas sin perder céntimos", () => {
    const res = distributeTips(1000, [
      { staff: staff("a"), hoursWorked: 1 },
      { staff: staff("b"), hoursWorked: 1 },
      { staff: staff("c"), hoursWorked: 1 },
    ], "hours");
    expect(res.reduce((s, a) => s + a.shareCents, 0)).toBe(1000);
    expect(res.map((a) => a.shareCents).sort()).toEqual([333, 333, 334]);
  });
  it("partes iguales ignora horas pero excluye a quien no fichó", () => {
    const res = distributeTips(300, [
      { staff: staff("a"), hoursWorked: 8 },
      { staff: staff("b"), hoursWorked: 1 },
      { staff: staff("c"), hoursWorked: 0 },
    ], "equal");
    expect(res).toEqual([{ staffId: "a", shareCents: 150 }, { staffId: "b", shareCents: 150 }, { staffId: "c", shareCents: 0 }]);
  });
  it("por peso multiplica horas × peso", () => {
    const res = distributeTips(300, [
      { staff: staff("a", 2), hoursWorked: 1 },
      { staff: staff("b", 1), hoursWorked: 1 },
    ], "weight");
    expect(res).toEqual([{ staffId: "a", shareCents: 200 }, { staffId: "b", shareCents: 100 }]);
  });
  it("sin propinas o sin nadie fichado reparte cero", () => {
    expect(distributeTips(500, [{ staff: staff("a"), hoursWorked: 0 }], "hours")).toEqual([{ staffId: "a", shareCents: 0 }]);
  });
});

describe("fichajes", () => {
  const e = (staffId: string, action: TimeEntry["action"], at: string): TimeEntry => ({ id: at + staffId, staffId, action, at, correctionReason: null });
  const entries = [
    e("a", "in", "2026-12-20T08:00:00Z"),
    e("a", "pause", "2026-12-20T10:00:00Z"),
    e("a", "resume", "2026-12-20T10:30:00Z"),
    e("a", "out", "2026-12-20T14:00:00Z"),
    e("b", "in", "2026-12-20T12:00:00Z"),
  ];
  it("descuenta pausas y cuenta tramos abiertos hasta el corte", () => {
    const hours = workedHoursByStaff(entries, "2026-12-20T00:00:00Z", "2026-12-20T16:00:00Z");
    expect(hours.get("a")).toBeCloseTo(5.5);
    expect(hours.get("b")).toBeCloseTo(4);
  });
  it("recorta al rango pedido", () => {
    expect(workedHoursByStaff(entries, "2026-12-20T09:00:00Z", "2026-12-20T16:00:00Z").get("a")).toBeCloseTo(4.5);
  });
  it("estado actual de fichaje", () => {
    expect(clockStateOf(entries, "a")).toBe("out");
    expect(clockStateOf(entries, "b")).toBe("working");
    expect(clockStateOf(entries, "z")).toBe("out");
  });
});

describe("kdsSeverity", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  it("semáforo según el umbral", () => {
    expect(kdsSeverity(ago(5), 12, now)).toBe("on_time");
    expect(kdsSeverity(ago(12), 12, now)).toBe("delayed");
    expect(kdsSeverity(ago(24), 12, now)).toBe("critical");
  });
});

describe("normalizeElement", () => {
  it("mantiene el elemento dentro del lienzo y normaliza rotación y sillas", () => {
    const el: FloorElement = { id: "x", zoneId: "z", label: "M", shape: "square", style: "standard", seats: 4.6, xPct: 95, yPct: -5, wPct: 20, hPct: 10, rotationDeg: -90, status: "free" };
    expect(normalizeElement(el)).toMatchObject({ xPct: 80, yPct: 0, seats: 5, rotationDeg: 270 });
  });
  it("paredes y columnas no tienen sillas", () => {
    const wall: FloorElement = { id: "w", zoneId: "z", label: "Pared", shape: "wall", style: "standard", seats: 3, xPct: 0, yPct: 0, wPct: 50, hPct: 4, rotationDeg: 0, status: "free" };
    expect(normalizeElement(wall).seats).toBe(0);
  });
});

import { sortMenu, validateMenuItemInput } from "./menu";
describe("carta", () => {
  it("normaliza el nombre y rechaza datos absurdos", () => {
    expect(validateMenuItemInput({ name: " Caña  doble ", category: "drinks", priceCents: 300, station: "bar" })).toMatchObject({ ok: true, value: { name: "Caña doble" } });
    expect(validateMenuItemInput({ name: "x".repeat(61), category: "drinks", priceCents: 300, station: "bar" }).ok).toBe(false);
    expect(validateMenuItemInput({ name: "Agua", category: "drinks", priceCents: -1, station: "bar" }).ok).toBe(false);
    expect(validateMenuItemInput({ name: "Agua", category: "postres" as never, priceCents: 100, station: "bar" }).ok).toBe(false);
  });
  it("ordena por categoría y luego por orden", () => {
    const m = (id: string, category: "drinks" | "tapas" | "food", sortOrder: number) => ({ id, name: id, category, sortOrder, priceCents: 1, station: "bar" as const, active: true, allergens: [], modifierGroups: [], course: null });
    expect(sortMenu([m("p", "food", 0), m("b2", "drinks", 1), m("t", "tapas", 0), m("b1", "drinks", 0)]).map((x) => x.id)).toEqual(["b1", "b2", "t", "p"]);
  });
});

describe("alta del local", () => {
  const ok = { activationCode: "TF-ALTA-0001", restaurantName: "Bar Pepe", ownerName: "Pepe", ownerEmail: "pepe@bar.es", managerPin: "8271" };
  it("normaliza el código dictado", () => {
    expect(normalizeActivationCode(" tf alta-0001 ")).toBe("TF-ALTA-0001");
    expect(normalizeActivationCode("alta0001")).toBe("TF-ALTA-0001");
    expect(normalizeActivationCode("tf-alta-12")).toBe("TF-ALTA-0012");
    expect(normalizeActivationCode("TF-ALTA-12345")).toBe("TF-ALTA-12345");
    expect(formatActivationCode(7)).toBe("TF-ALTA-0007");
  });
  it("detecta PIN fáciles", () => {
    expect(["1111", "1234", "4321", "0123"].map(isWeakPin)).toEqual([true, true, true, true]);
    expect(["8271", "1243", "0000x"].map(isWeakPin)).toEqual([false, false, false]);
  });
  it("valida todos los campos", () => {
    expect(validateOnboardingInput(ok)).toEqual({});
    const e = validateOnboardingInput({ activationCode: "123", restaurantName: " ", ownerName: "", ownerEmail: "x", managerPin: "12" });
    expect(Object.keys(e).sort()).toEqual(["activationCode", "managerPin", "ownerEmail", "ownerName", "restaurantName"]);
  });
});
