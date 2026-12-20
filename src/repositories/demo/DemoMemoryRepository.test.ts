import { beforeEach, describe, expect, it } from "vitest";
import { RepositoryError } from "../Repository";
import { DemoMemoryRepository } from "./DemoMemoryRepository";
import { createDemoState } from "./seed";

const NOW = Date.parse("2026-12-20T20:00:00Z");

describe("DemoMemoryRepository", () => {
  let repo: DemoMemoryRepository;
  beforeEach(() => {
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
  });

  it("carga el local demo", async () => {
    expect((await repo.getRestaurant()).name).toBe("Bar La Esquina");
    expect(await repo.listZones()).toHaveLength(2);
    expect(await repo.listFloorElements("terraza")).toHaveLength(3);
  });

  it("flujo completo: pedir, enviar, marcar lista y cobrar", async () => {
    const changes: string[] = [];
    repo.subscribe((e) => changes.push(e));

    await repo.addLine("m3", "d1");
    await repo.addLine("m3", "d1");
    let ticket = await repo.addLine("m3", "f1", { note: "picante" });
    expect(ticket.lines.map((l) => [l.name, l.qty])).toEqual([["Caña Estrella", 2], ["Patatas Bravas", 1]]);
    expect((await repo.listFloorElements()).find((e) => e.id === "m3")?.status).toBe("occupied");

    await expect(repo.checkoutTable({ tableId: "m3", method: "card", tipCents: 0 })).rejects.toMatchObject({ code: "conflict" });

    ticket = await repo.sendDraftLines("m3");
    expect(ticket.lines.every((l) => l.status === "sent" && l.sentAt)).toBe(true);
    await expect(repo.setDraftLineQty(ticket.lines[0].id, 5)).rejects.toBeInstanceOf(RepositoryError);
    await repo.markLineReady(ticket.lines[1].id);

    await expect(repo.checkoutTable({ tableId: "m3", method: "cash", tipCents: 0, cashGivenCents: 500 })).rejects.toMatchObject({ code: "invalid" });
    const pay = await repo.checkoutTable({ tableId: "m3", method: "mixed", tipCents: 130, cardCents: 1000, cashGivenCents: 500 });
    expect(pay).toMatchObject({ subtotalCents: 1270, tipCents: 130, cardCents: 1000, cashCents: 400, totalCents: 1400, tableLabel: "M3" });
    expect(await repo.getOpenTicket("m3")).toBeNull();
    expect((await repo.listFloorElements()).find((e) => e.id === "m3")?.status).toBe("cleaning");
    await repo.addLine("m3", "d4");
    expect((await repo.listFloorElements()).find((e) => e.id === "m3")?.status).toBe("occupied");
    expect(changes).toContain("payments");
  });

  it("sin pantalla en cocina, lo enviado queda listo y se puede cobrar directamente", async () => {
    await repo.updateSettings({ hasKitchenDisplay: false });
    await repo.addLine("m4", "d2");
    const ticket = await repo.sendDraftLines("m4");
    expect(ticket.lines[0].status).toBe("ready");
    await repo.addLine("m4", "d2");
    await expect(repo.checkoutTable({ tableId: "m4", method: "card", tipCents: 0 })).resolves.toMatchObject({ subtotalCents: 760 });
  });

  it("no deja borrar mesas con comanda abierta (ni directamente ni al guardar el plano)", async () => {
    await expect(repo.deleteFloorElement("m1")).rejects.toMatchObject({ code: "conflict" });
    const salon = await repo.listFloorElements("salon");
    await expect(repo.saveFloorLayout("salon", salon.filter((e) => e.id !== "m1"))).rejects.toMatchObject({ code: "conflict" });
    await repo.deleteFloorElement("m3");
    expect((await repo.listFloorElements()).some((e) => e.id === "m3")).toBe(false);
  });

  it("guardar el plano normaliza y conserva el estado de servicio", async () => {
    const salon = await repo.listFloorElements("salon");
    const moved = salon.map((e) => (e.id === "m1" ? { ...e, xPct: 150, status: "free" as const } : e));
    const saved = await repo.saveFloorLayout("salon", moved);
    const m1 = saved.find((e) => e.id === "m1")!;
    expect(m1.xPct).toBe(100 - m1.wPct);
    expect(m1.status).toBe("occupied");
  });

  it("une mesas y deshace la unión al cobrar", async () => {
    await repo.createTableGroup(["m1", "m3"]);
    await expect(repo.createTableGroup(["m3", "m4"])).rejects.toMatchObject({ code: "conflict" });
    await expect(repo.createTableGroup(["m4", "w1"])).rejects.toMatchObject({ code: "invalid" });
    await repo.checkoutTable({ tableId: "m1", method: "card", tipCents: 0 });
    expect(await repo.listTableGroups()).toEqual([]);
  });

  it("PIN: verifica, cambia y evita duplicados", async () => {
    expect((await repo.verifyPin("1234"))?.fullName).toBe("Carlos (Sala)");
    expect(await repo.verifyPin("0000")).toBeNull();
    await expect(repo.setStaffPin("s1", "2345")).rejects.toMatchObject({ code: "conflict" });
    await repo.setStaffPin("s1", "9999");
    expect((await repo.verifyPin("9999"))?.id).toBe("s1");
    expect(await repo.verifyPin("1234")).toBeNull();
  });

  it("fichajes con secuencia válida", async () => {
    await expect(repo.clock("s1", "in")).rejects.toMatchObject({ code: "conflict" });
    await repo.clock("s1", "pause");
    await repo.clock("s1", "resume");
    await repo.clock("s1", "out");
    await expect(repo.clock("s1", "pause")).rejects.toMatchObject({ code: "conflict" });
  });

  it("cierre de turno: reparte propinas por horas y abre turno nuevo", async () => {
    const before = await repo.getCurrentShift();
    const closure = await repo.closeShift("hours");
    expect(closure.totals.tipsCents).toBe(300);
    expect(closure.allocations.reduce((s, a) => s + a.shareCents, 0)).toBe(300);
    // Diego (7 h) > Carlos (6,5 h) > Elena (6 h) > Marta (5 h)
    const share = Object.fromEntries(closure.allocations.map((a) => [a.staffId, a.shareCents]));
    expect(share.s4).toBeGreaterThan(share.s1);
    expect(share.s1).toBeGreaterThan(share.s3);
    const after = await repo.getCurrentShift();
    expect(after.id).not.toBe(before.id);
    expect(await repo.listShiftPayments()).toEqual([]);
  });

  it("enlaces de vinculación: crea, oculta el token y revoca", async () => {
    const created = await repo.createDeviceLink({ role: "kitchen", label: "Tablet cocina", ttlMinutes: 60 });
    expect(created.url).toContain("/vincular?token=");
    const links = await repo.listDeviceLinks();
    expect(links.find((l) => l.id === created.link.id)).not.toHaveProperty("token");
    await repo.revokeDeviceLink(created.link.id);
    expect((await repo.listDeviceLinks()).find((l) => l.id === created.link.id)?.revokedAt).not.toBeNull();
  });

  it("devuelve copias: mutar el resultado no altera el estado", async () => {
    const els = await repo.listFloorElements();
    els[0].label = "HACKED";
    expect((await repo.listFloorElements())[0].label).not.toBe("HACKED");
  });
});

describe("DemoMemoryRepository · carta", () => {
  let repo: DemoMemoryRepository;
  beforeEach(() => {
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
  });

  it("añade un producto y aparece en la carta para pedir", async () => {
    const changes: string[] = [];
    repo.subscribe((e) => changes.push(e));
    const item = await repo.upsertMenuItem({ name: "  Vermut   de grifo ", category: "drinks", priceCents: 350, station: "bar" });
    expect(item).toMatchObject({ name: "Vermut de grifo", active: true, sortOrder: 4 });
    expect((await repo.listMenuItems()).map((m) => m.name)).toContain("Vermut de grifo");
    expect(changes).toContain("menu");
  });

  it("valida nombre, precio y duplicados", async () => {
    await expect(repo.upsertMenuItem({ name: " ", category: "drinks", priceCents: 100, station: "bar" })).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.upsertMenuItem({ name: "Caro", category: "drinks", priceCents: 250_000, station: "bar" })).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.upsertMenuItem({ name: "Gratis", category: "drinks", priceCents: 1.5, station: "bar" })).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.upsertMenuItem({ name: "caña estrella", category: "drinks", priceCents: 300, station: "bar" })).rejects.toMatchObject({ code: "conflict" });
  });

  it("cambiar el precio no altera lo ya pedido, pero sí lo que se pida después", async () => {
    await repo.addLine("m3", "d1");
    const caña = (await repo.listMenuItems()).find((m) => m.id === "d1")!;
    await repo.upsertMenuItem({ ...caña, priceCents: 300 });
    let ticket = await repo.getOpenTicket("m3");
    expect(ticket!.lines[0].priceCents).toBe(260);
    await repo.sendDraftLines("m3");
    ticket = await repo.addLine("m3", "d1");
    expect(ticket.lines.map((l) => l.priceCents)).toEqual([260, 300]);
  });

  it("agotado: desaparece de la carta para pedir pero el gerente lo sigue viendo", async () => {
    const croquetas = (await repo.listMenuItems()).find((m) => m.id === "f2")!;
    await repo.upsertMenuItem({ ...croquetas, active: false });
    expect((await repo.listMenuItems()).some((m) => m.id === "f2")).toBe(false);
    expect((await repo.listMenuItems({ includeUnavailable: true })).find((m) => m.id === "f2")?.active).toBe(false);
    await expect(repo.addLine("m3", "f2")).rejects.toMatchObject({ code: "not_found" });
  });

  it("quitar un producto conserva las comandas abiertas que lo tenían", async () => {
    await repo.deleteMenuItem("f1"); // Patatas Bravas, pedidas en M1
    expect((await repo.listMenuItems({ includeUnavailable: true })).some((m) => m.id === "f1")).toBe(false);
    const m1 = await repo.getOpenTicket("m1");
    expect(m1!.lines.find((l) => l.name === "Patatas Bravas")).toMatchObject({ priceCents: 750, menuItemId: null });
    await expect(repo.checkoutTable({ tableId: "m1", method: "card", tipCents: 0 })).resolves.toMatchObject({ subtotalCents: 1270 });
  });
});
