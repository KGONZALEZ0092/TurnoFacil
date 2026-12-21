import { beforeEach, describe, expect, it } from "vitest";
import { isOnKds } from "../../domain/order";
import { memoryStorage, withOfflineQueue } from "../offline/OfflineRepository";
import { RepositoryError } from "../Repository";
import { DemoMemoryRepository } from "./DemoMemoryRepository";
import { createDemoState } from "./seed";

const NOW = Date.parse("2026-12-20T20:00:00Z");

describe("comandas: extras, tiempos, invitaciones y cuenta dividida", () => {
  let repo: DemoMemoryRepository;
  beforeEach(() => {
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
  });

  it("con extras: precio sumado, alérgenos copiados y líneas distintas por opción", async () => {
    await expect(repo.addLine("m3", "f5")).rejects.toThrow(/punto/i);
    await repo.addLine("m3", "f5", { modifiers: [{ groupId: "g-punto", optionId: "o-poco" }, { groupId: "g-extras", optionId: "o-bacon" }] });
    await repo.addLine("m3", "f5", { modifiers: [{ groupId: "g-punto", optionId: "o-poco" }, { groupId: "g-extras", optionId: "o-bacon" }] });
    const t = await repo.addLine("m3", "f5", { modifiers: [{ groupId: "g-punto", optionId: "o-hecha" }] });
    expect(t.lines.map((l) => [l.qty, l.priceCents, l.modifiers.map((m) => m.name).join("+")])).toEqual([
      [2, 1290 + 150, "Poco hecha+Bacon"],
      [1, 1290, "Muy hecha"],
    ]);
    expect(t.lines[0].allergens).toContain("gluten");
    expect(t.lines[0].course).toBe(2); // comida → segundos por defecto
  });

  it("los segundos esperan a «Marchar»; los primeros salen al enviar", async () => {
    await repo.addLine("m3", "f1"); // bravas → primeros
    await repo.addLine("m3", "f4"); // pulpo → segundos
    let t = await repo.sendDraftLines("m3");
    expect(t.lines.filter(isOnKds).map((l) => l.name)).toEqual(["Patatas Bravas"]);
    await expect(repo.fireCourse("m3", 3)).rejects.toThrow(/esperando/);
    t = await repo.fireCourse("m3", 2);
    expect(t.lines.every(isOnKds)).toBe(true);
  });

  it("cambiar el tiempo de una línea antes de enviarla", async () => {
    const t = await repo.addLine("m3", "f4");
    const changed = await repo.setLineCourse(t.lines[0].id, 1);
    expect(changed.lines[0].course).toBe(1);
    const sent = await repo.sendDraftLines("m3");
    expect(isOnKds(sent.lines[0])).toBe(true);
    await expect(repo.setLineCourse(t.lines[0].id, 2)).rejects.toThrow(/ya se envió/);
  });

  it("servido y comensales", async () => {
    await repo.markLineServed("l3");
    expect((await repo.getOpenTicket("m2"))!.lines.find((l) => l.id === "l3")!.servedAt).not.toBeNull();
    expect((await repo.setGuests("m3", 5)).guests).toBe(5);
    await expect(repo.setGuests("m3", 0)).rejects.toThrow();
  });

  it("invitar y anular piden motivo y, con PIN, que sea de gerente", async () => {
    await expect(repo.adjustLine({ lineId: "l3", action: "comp", reason: "" })).rejects.toThrow(/motivo/);
    await expect(repo.adjustLine({ lineId: "l3", action: "comp", reason: "cliente habitual", managerPin: "1234" })).rejects.toBeInstanceOf(RepositoryError);
    let t = await repo.adjustLine({ lineId: "l3", action: "comp", reason: "cliente habitual", managerPin: "4567" });
    expect(t.lines.find((l) => l.id === "l3")!.compReason).toBe("cliente habitual");
    t = await repo.adjustLine({ lineId: "l4", action: "void", reason: "se quemaron" });
    expect(t.lines.find((l) => l.id === "l4")!.voidReason).toBe("se quemaron");
    const pay = await repo.checkoutTable({ tableId: "m2", method: "cash", tipCents: 0, cashGivenCents: 0 });
    expect(pay.subtotalCents).toBe(0); // todo invitado o anulado
  });

  it("descuento con motivo, y no una vez empezado a cobrar", async () => {
    await expect(repo.setDiscount({ tableId: "m2", pct: 10, reason: "" })).rejects.toThrow(/motivo/);
    await repo.setDiscount({ tableId: "m2", pct: 10, reason: "amigos" });
    // 3 copas (1140) + croquetas (900) = 2040 - 10 % = 1836
    const part = await repo.checkoutTable({ tableId: "m2", method: "card", tipCents: 0, part: { lines: [{ lineId: "l4", qty: 1 }] } });
    expect(part.subtotalCents).toBe(810);
    await expect(repo.setDiscount({ tableId: "m2", pct: 20, reason: "más" })).rejects.toThrow(/cobrada en parte/);
    const t = await repo.getOpenTicket("m2");
    expect(t).not.toBeNull();
    expect(t!.paidCents).toBe(810);
  });

  it("dividir a partes iguales: la mesa se cierra con el último pago exacto", async () => {
    // M2: 3 copas + croquetas = 2040 → 3 partes de 680
    for (let i = 0; i < 2; i++) {
      await repo.checkoutTable({ tableId: "m2", method: "card", tipCents: 0, part: { amountCents: 680 } });
      expect(await repo.getOpenTicket("m2")).not.toBeNull();
    }
    await expect(repo.checkoutTable({ tableId: "m2", method: "card", tipCents: 0, part: { amountCents: 700 } })).rejects.toThrow(/más de lo que queda/);
    await repo.checkoutTable({ tableId: "m2", method: "card", tipCents: 0 });
    expect(await repo.getOpenTicket("m2")).toBeNull();
    const summary = await repo.getCashSummary();
    const orders = await repo.listClosedOrders({ from: new Date(NOW - 60_000).toISOString(), to: new Date(NOW).toISOString() });
    expect(orders.filter((o) => o.payment.tableLabel === "M2").reduce((a, o) => a + o.payment.subtotalCents, 0)).toBe(2040);
    expect(summary.closedTables).toBeGreaterThanOrEqual(1);
  });
});

describe("cola offline con el modelo nuevo", () => {
  it("extras, tiempos y cobro por partes sin red se sincronizan en orden", async () => {
    const server = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
    let down = false;
    const inner = new Proxy(server, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver);
        if (typeof v !== "function") return v;
        if (prop === "subscribe") return v.bind(target);
        return (...args: unknown[]) => (down ? Promise.reject(new RepositoryError("network", "Failed to fetch")) : v.apply(target, args));
      },
    });
    const repo = withOfflineQueue(inner, { storage: memoryStorage(), now: () => NOW });
    await repo.listMenuItems();
    await repo.listOpenTickets();
    await repo.getRestaurant();
    down = true;
    let t = await repo.addLine("m3", "f5", { modifiers: [{ groupId: "g-punto", optionId: "o-poco" }, { groupId: "g-extras", optionId: "o-queso" }] });
    expect(t.lines[0].priceCents).toBe(1390);
    await repo.setGuests("m3", 2);
    t = await repo.sendDraftLines("m3");
    expect(isOnKds(t.lines[0])).toBe(false); // segundos, esperando
    t = await repo.fireCourse("m3", 2);
    expect(isOnKds(t.lines[0])).toBe(true);
    await repo.checkoutTable({ tableId: "m3", method: "card", tipCents: 0, part: { amountCents: 500 }, clientOpId: "op-a" });
    expect((await repo.getOpenTicket("m3"))!.paidCents).toBe(500);
    down = false;
    await repo.flush();
    const s = await server.getOpenTicket("m3");
    expect(s).toMatchObject({ guests: 2, paidCents: 500 });
    expect(s!.lines[0]).toMatchObject({ priceCents: 1390, course: 2 });
    expect(s!.lines[0].firedAt).not.toBeNull();
  });
});
