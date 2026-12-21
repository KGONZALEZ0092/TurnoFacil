import { addDays, toLocalDate, weekStart } from "../../domain/rota";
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
    await expect(repo.checkoutTable({ tableId: "m1", method: "card", tipCents: 0 })).resolves.toMatchObject({ subtotalCents: 1270 + 1650 }); // + el pulpo que espera como segundo
  });
});

describe("DemoMemoryRepository · QR y dispositivos", () => {
  let repo: DemoMemoryRepository;
  let clock: number;
  beforeEach(() => {
    clock = NOW;
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => clock, linkBaseUrl: "https://bar.test" });
  });
  const active = async () => (await repo.listDevices()).filter((d) => !d.revokedAt).map((d) => d.id);

  it("muestra el QR impreso de cada rol para reimprimir, sin exponer tokens en el listado", async () => {
    const sala = await repo.getPrintedLink("waiter");
    expect(sala).toMatchObject({ token: "TF-SALA-2026", url: "https://bar.test/vincular?token=TF-SALA-2026", link: { kind: "printed", expiresAt: null } });
    for (const l of await repo.listDeviceLinks()) expect(l).not.toHaveProperty("token");
  });

  it("vincular con el QR impreso: el dispositivo recuerda con qué QR entró", async () => {
    const res = await repo.redeemDeviceLink("TF-SALA-2026", "Móvil de Lucía");
    expect(res).toMatchObject({ status: "bound", device: { role: "waiter", linkId: "qr_sala", label: "Móvil de Lucía", revokedAt: null } });
    expect((await repo.listDeviceLinks()).find((l) => l.id === "qr_sala")?.usedAt).toBe(new Date(NOW).toISOString());
  });

  it("renovar SIN desconectar: el papel viejo deja de valer, los móviles siguen", async () => {
    const before = await active();
    const rot = await repo.rotatePrintedLink("waiter", { revokeDevices: false });
    expect(rot.revokedLinkIds).toEqual(["qr_sala"]);
    expect(rot.revokedDeviceIds).toEqual([]);
    expect(await active()).toEqual(before);
    await expect(repo.redeemDeviceLink("TF-SALA-2026", "x")).rejects.toMatchObject({ code: "forbidden", message: expect.stringMatching(/ya no es válido/) });
    await expect(repo.redeemDeviceLink(rot.created.token, "Nuevo")).resolves.toMatchObject({ device: { linkId: rot.created.link.id } });
    expect((await repo.getPrintedLink("waiter"))?.token).toBe(rot.created.token);
  });

  it("renovar Y desconectar: caen los móviles de QR impresos anteriores de ese rol, no los de cocina", async () => {
    await repo.rotatePrintedLink("waiter", { revokeDevices: false }); // dev_1 y dev_3 entraron con el QR original
    const rot = await repo.rotatePrintedLink("waiter", { revokeDevices: true });
    expect(rot.revokedDeviceIds.sort()).toEqual(["dev_1", "dev_3"]);
    expect(await active()).toEqual(["dev_2"]);
    expect((await repo.listDeviceLinks()).filter((l) => l.kind === "printed").map((l) => l.role).sort()).toEqual(["kitchen", "manager", "waiter"]);
  });

  it("enlace temporal: caduca y se puede revocar junto con sus dispositivos", async () => {
    const tmp = await repo.createTemporaryLink({ role: "kitchen", label: "Tablet nueva", ttlMinutes: 30 });
    expect(tmp.link).toMatchObject({ kind: "temporary", expiresAt: new Date(NOW + 30 * 60_000).toISOString() });
    const res0 = await repo.redeemDeviceLink(tmp.token, "Tablet nueva");
    if (res0.status !== "bound") throw new Error("debería vincular al momento");
    const dev = res0.device;
    clock = NOW + 31 * 60_000;
    await expect(repo.redeemDeviceLink(tmp.token, "Otra")).rejects.toMatchObject({ message: expect.stringMatching(/caducado/) });
    expect((await repo.listDeviceLinks()).some((l) => l.id === tmp.link.id)).toBe(false);
    expect((await repo.listDeviceLinks({ includeInactive: true })).some((l) => l.id === tmp.link.id)).toBe(true);
    const res = await repo.revokeDeviceLink(tmp.link.id, { revokeDevices: true });
    expect(res.revokedDeviceIds).toEqual([dev.id]);
  });

  it("valida los enlaces temporales", async () => {
    await expect(repo.createTemporaryLink({ role: "waiter", label: " ", ttlMinutes: 60 })).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.createTemporaryLink({ role: "waiter", label: "x", ttlMinutes: 8 * 24 * 60 })).rejects.toMatchObject({ code: "invalid" });
  });

  it("revocar un dispositivo concreto", async () => {
    await repo.revokeDevice("dev_3");
    expect(await active()).toEqual(["dev_1", "dev_2"]);
  });
});

describe("DemoMemoryRepository · QR de gerente con segunda barrera", () => {
  let repo: DemoMemoryRepository;
  let clock: number;
  beforeEach(() => {
    clock = NOW;
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => clock });
  });
  const request = async (label = "Portátil oficina") => {
    const res = await repo.redeemDeviceLink("TF-GERENTE-2026", label);
    if (res.status !== "pending_approval") throw new Error("el QR de gerente no debe vincular directamente");
    return res.request;
  };
  const lastCode = () => repo.demoOutbox().at(-1)!.code;
  const managerDevices = async () => (await repo.listDevices()).filter((d) => d.role === "manager" && !d.revokedAt);

  it("escanear el QR de gerente solo crea una solicitud y envía un código al dueño", async () => {
    const req = await request();
    expect(req).toMatchObject({ status: "pending", sentTo: "d***@barlaesquina.es", deviceId: null });
    expect(await managerDevices()).toEqual([]);
    const mail = repo.demoOutbox().at(-1)!;
    expect(mail.to).toBe("diego@barlaesquina.es");
    expect(mail.code).toMatch(/^\d{6}$/);
    expect(await repo.listManagerBindRequests()).toHaveLength(1);
  });

  it("con el código correcto queda vinculado como gerente", async () => {
    const req = await request();
    const dev = await repo.confirmManagerBinding(req.id, lastCode());
    expect(dev).toMatchObject({ role: "manager", linkId: "qr_gerente", label: "Portátil oficina" });
    expect((await repo.getManagerBindRequest(req.id)).device?.id).toBe(dev.id);
    expect(await repo.listManagerBindRequests()).toEqual([]);
  });

  it("5 códigos incorrectos anulan la solicitud", async () => {
    const req = await request();
    const wrong = lastCode() === "000000" ? "111111" : "000000";
    for (let i = 4; i >= 1; i--) {
      await expect(repo.confirmManagerBinding(req.id, wrong)).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining(`${i}`) });
    }
    await expect(repo.confirmManagerBinding(req.id, wrong)).rejects.toMatchObject({ code: "forbidden" });
    await expect(repo.confirmManagerBinding(req.id, lastCode())).rejects.toMatchObject({ code: "conflict" });
    expect(await managerDevices()).toEqual([]);
  });

  it("la solicitud caduca a los 10 minutos", async () => {
    const req = await request();
    clock = NOW + 11 * 60_000;
    await expect(repo.confirmManagerBinding(req.id, lastCode())).rejects.toMatchObject({ message: expect.stringMatching(/caducado/) });
    expect((await repo.getManagerBindRequest(req.id)).request.status).toBe("expired");
    expect(await repo.listManagerBindRequests()).toEqual([]);
  });

  it("un gerente conectado la aprueba o la rechaza", async () => {
    const a = await request("Móvil de Diego");
    const b = await request("Desconocido");
    await repo.decideManagerBindRequest(a.id, true);
    await repo.decideManagerBindRequest(b.id, false);
    expect((await repo.getManagerBindRequest(a.id)).device).toMatchObject({ role: "manager", label: "Móvil de Diego" });
    expect((await repo.getManagerBindRequest(b.id)).request.status).toBe("rejected");
    await expect(repo.confirmManagerBinding(b.id, "123456")).rejects.toMatchObject({ code: "conflict" });
  });

  it("renovar el QR de gerente anula las solicitudes del papel viejo", async () => {
    const req = await request();
    await repo.rotatePrintedLink("manager", { revokeDevices: false });
    await expect(repo.confirmManagerBinding(req.id, lastCode())).rejects.toMatchObject({ message: expect.stringMatching(/ya no es válido/) });
    await expect(repo.redeemDeviceLink("TF-GERENTE-2026", "x")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("no se pueden acumular más de 3 solicitudes pendientes", async () => {
    await request("1");
    await request("2");
    await request("3");
    await expect(request("4")).rejects.toMatchObject({ code: "conflict" });
  });

  it("no hay enlaces temporales de gerente", async () => {
    await expect(repo.createTemporaryLink({ role: "manager" as never, label: "x", ttlMinutes: 60 })).rejects.toMatchObject({ code: "invalid" });
  });

  it("PIN: managerOnly rechaza a camareros y 5 fallos bloquean 15 minutos", async () => {
    expect(await repo.verifyPin("1234", { managerOnly: true })).toBeNull();
    expect((await repo.verifyPin("4567", { managerOnly: true }))?.fullName).toMatch(/Diego/);
    for (let i = 0; i < 5; i++) expect(await repo.verifyPin("0000")).toBeNull();
    await expect(repo.verifyPin("4567")).rejects.toMatchObject({ code: "forbidden", message: expect.stringMatching(/Demasiados/) });
    clock = NOW + 16 * 60_000;
    expect((await repo.verifyPin("4567"))?.fullName).toMatch(/Diego/);
  });

  it("un acierto reinicia el contador de fallos", async () => {
    for (let i = 0; i < 4; i++) await repo.verifyPin("0000");
    await repo.verifyPin("1234");
    for (let i = 0; i < 4; i++) await repo.verifyPin("0000");
    expect((await repo.verifyPin("1234"))?.fullName).toMatch(/Carlos/);
  });
});

describe("DemoMemoryRepository · alta con código de activación", () => {
  let repo: DemoMemoryRepository;
  beforeEach(() => {
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
    expect(repo.demoActivationCode()).toBe("TF-ALTA-0001");
  });
  const input = (over: Partial<Parameters<DemoMemoryRepository["activateRestaurant"]>[0]> = {}) => ({
    activationCode: "tf alta 0001",
    restaurantName: "Chiringuito Las Olas",
    ownerName: "Lucía",
    ownerEmail: "Lucia@LasOlas.es",
    managerPin: "8271",
    ...over,
  });

  it("crea el local con zonas base, el dueño con su PIN y los 3 QR impresos", async () => {
    const res = await repo.activateRestaurant(input());
    expect(repo.restaurantId).toBe(res.restaurantId);
    expect((await repo.getRestaurant()).name).toBe("Chiringuito Las Olas");
    expect((await repo.listZones()).map((z) => z.name)).toEqual(["Salón Interior", "Terraza"]);
    expect(await repo.listStaff()).toEqual([expect.objectContaining({ id: res.ownerStaffId, role: "owner" })]);
    expect((await repo.verifyPin("8271", { managerOnly: true }))?.id).toBe(res.ownerStaffId);
    for (const role of ["waiter", "kitchen", "manager"] as const) {
      expect((await repo.getPrintedLink(role))?.token).toMatch(/^TF-[SCG]-/);
    }
    expect(await repo.listDevices()).toEqual([]);
    // El QR de gerente del local nuevo avisa al email del dueño
    const r = await repo.redeemDeviceLink((await repo.getPrintedLink("manager"))!.token, "Portátil");
    expect(r).toMatchObject({ status: "pending_approval", request: { sentTo: "l***@lasolas.es" } });
  });

  it("el código es de un solo uso, incluso tras resetear la demo", async () => {
    await repo.activateRestaurant(input());
    repo.reset();
    await expect(repo.activateRestaurant(input())).rejects.toMatchObject({ code: "conflict" });
    expect(repo.demoActivationCode()).toBe("TF-ALTA-0002");
    expect(repo.issueActivationCode()).toBe("TF-ALTA-0003");
  });

  it("rechaza códigos inventados y datos incompletos sin tocar la demo", async () => {
    await expect(repo.activateRestaurant(input({ activationCode: "TF-XXXX-0001" }))).rejects.toMatchObject({ code: "invalid" });
    // Un código del contador que todavía no se ha emitido no sirve.
    await expect(repo.activateRestaurant(input({ activationCode: "TF-ALTA-0002" }))).rejects.toMatchObject({ code: "forbidden" });
    await expect(repo.activateRestaurant(input({ ownerEmail: "sin-arroba" }))).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.activateRestaurant(input({ managerPin: "1234" }))).rejects.toMatchObject({ message: expect.stringMatching(/fácil/) });
    expect((await repo.getRestaurant()).name).toBe("Bar La Esquina");
    expect(repo.demoActivationCode()).toBe("TF-ALTA-0001");
  });
});

describe("DemoMemoryRepository · cuadrante", () => {
  let repo: DemoMemoryRepository;
  beforeEach(() => {
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
  });

  it("la demo trae cuadrante de tres semanas y fichajes de días anteriores", async () => {
    const today = toLocalDate(new Date(NOW));
    const monday = weekStart(today);
    const week = await repo.listRotaShifts({ from: monday, to: addDays(monday, 6) });
    expect(week.length).toBeGreaterThan(10);
    const history = await repo.listTimeEntries({ from: new Date(NOW - 7 * 86_400_000).toISOString(), to: new Date(NOW).toISOString() });
    expect(history.filter((e) => e.action === "out").length).toBeGreaterThan(3);
  });

  it("asigna, cambia y quita turnos; no repite el mismo turno el mismo día", async () => {
    const date = "2027-01-04";
    const s = await repo.upsertRotaShift({ staffId: "s1", date, slot: "morning" });
    expect(s).toMatchObject({ date, slot: "morning", staffId: "s1" });
    await expect(repo.upsertRotaShift({ staffId: "s1", date, slot: "morning" })).rejects.toMatchObject({ code: "conflict" });
    const moved = await repo.upsertRotaShift({ id: s.id, staffId: "s1", date, slot: "night" });
    expect(moved.slot).toBe("night");
    expect(await repo.listRotaShifts({ from: date, to: date })).toHaveLength(1);
    await repo.deleteRotaShift(s.id);
    expect(await repo.listRotaShifts({ from: date, to: date })).toHaveLength(0);
    await expect(repo.upsertRotaShift({ staffId: "s1", date: "4-1-2027", slot: "morning" })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("DemoMemoryRepository · histórico de pedidos", () => {
  it("guarda cada cobro con sus líneas, del más reciente al más antiguo, y filtra por fechas", async () => {
    const repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
    const all = await repo.listClosedOrders({ from: new Date(NOW - 4 * 86_400_000).toISOString(), to: new Date(NOW).toISOString() });
    expect(all.length).toBeGreaterThanOrEqual(8);
    expect(all.map((o) => o.payment.paidAt)).toEqual([...all.map((o) => o.payment.paidAt)].sort().reverse());
    for (const o of all) {
      expect(o.lines.reduce((a, l) => a + l.priceCents * l.qty, 0)).toBe(o.payment.subtotalCents);
      expect(o.payment.cardCents + o.payment.cashCents).toBe(o.payment.totalCents);
    }

    await repo.sendDraftLines("m1").catch(() => {});
    const paid = await repo.checkoutTable({ tableId: "m1", method: "card", tipCents: 50 });
    const today = await repo.listClosedOrders({ from: new Date(NOW - 3_600_000).toISOString(), to: new Date(NOW).toISOString() });
    expect(today[0].payment.id).toBe(paid.id);
    expect(today[0].lines.map((l) => l.name)).toEqual(["Caña Estrella", "Patatas Bravas", "Pulpo a la Gallega"]);
    expect(today[0].waiterStaffId).toBe("s1");
    // Cambiar el precio en la carta no altera el ticket ya cobrado.
    const cana = (await repo.listMenuItems()).find((m) => m.name === "Caña Estrella")!;
    await repo.upsertMenuItem({ ...cana, priceCents: 999 });
    const again = await repo.listClosedOrders({ from: new Date(NOW - 3_600_000).toISOString(), to: new Date(NOW).toISOString() });
    expect(again[0].lines[0].priceCents).toBe(260);
  });
});

describe("DemoMemoryRepository · cambios de turno", () => {
  it("se pide con PIN, el gerente lo aprueba y el turno cambia de persona", async () => {
    const repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
    const all = await repo.listRotaShifts({ from: "2000-01-01", to: "2100-01-01" });
    // La demo trae una solicitud de Carlos a Marta.
    const seeded = all.find((s) => s.swap);
    expect(seeded).toMatchObject({ staffId: "s1", swap: { toStaffId: "s3", note: "Tengo médico" } });
    const future = all.filter((s) => s.staffId === "s1" && Date.parse(s.startsAt) > NOW && !s.swap);
    const target = future.find((s) => !all.some((o) => o.staffId === "s2" && o.date === s.date && o.slot === s.slot))!;
    const past = all.find((s) => s.staffId === "s1" && Date.parse(s.startsAt) < NOW)!;

    await expect(repo.requestShiftSwap({ pin: "0000", shiftId: target.id, toStaffId: null, note: "" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(repo.requestShiftSwap({ pin: "2345", shiftId: target.id, toStaffId: null, note: "" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(repo.requestShiftSwap({ pin: "1234", shiftId: past.id, toStaffId: null, note: "" })).rejects.toMatchObject({ code: "invalid" });
    const asked = await repo.requestShiftSwap({ pin: "1234", shiftId: target.id, toStaffId: null, note: " Examen " });
    expect(asked.swap).toMatchObject({ toStaffId: null, note: "Examen" });

    await expect(repo.resolveShiftSwap({ shiftId: target.id, approve: true })).rejects.toMatchObject({ code: "invalid" });
    const moved = await repo.resolveShiftSwap({ shiftId: target.id, approve: true, toStaffId: "s2" });
    expect(moved).toMatchObject({ staffId: "s2", swap: null });
    await expect(repo.resolveShiftSwap({ shiftId: target.id, approve: false })).rejects.toMatchObject({ code: "invalid" });

    // Rechazar deja el turno como estaba; retirar también.
    const rejected = await repo.resolveShiftSwap({ shiftId: seeded!.id, approve: false });
    expect(rejected).toMatchObject({ staffId: "s1", swap: null });
    await repo.requestShiftSwap({ pin: "1234", shiftId: seeded!.id, toStaffId: "s3", note: "" });
    expect((await repo.requestShiftSwap({ pin: "1234", shiftId: seeded!.id, toStaffId: null, note: "", withdraw: true })).swap).toBeNull();
  });

  it("no aprueba si el compañero ya tiene ese turno ese día", async () => {
    const repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
    const all = await repo.listRotaShifts({ from: "2000-01-01", to: "2100-01-01" });
    const clash = all.find(
      (s) => s.staffId === "s1" && Date.parse(s.startsAt) > NOW && all.some((o) => o.staffId !== "s1" && o.date === s.date && o.slot === s.slot),
    )!;
    const other = all.find((o) => o.staffId !== "s1" && o.date === clash.date && o.slot === clash.slot)!;
    await repo.requestShiftSwap({ pin: "1234", shiftId: clash.id, toStaffId: other.staffId, note: "" });
    await expect(repo.resolveShiftSwap({ shiftId: clash.id, approve: true, toStaffId: other.staffId })).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("DemoMemoryRepository · kiosco y correcciones", () => {
  it("el kiosco ficha con PIN y rechaza un PIN incorrecto", async () => {
    const repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
    await expect(repo.clockByPin("0000", "in")).rejects.toMatchObject({ code: "forbidden" });
    // Carlos (1234) ya está trabajando en la demo: puede pausar, no volver a entrar.
    await expect(repo.clockByPin("1234", "in")).rejects.toMatchObject({ code: "conflict" });
    const r = await repo.clockByPin("1234", "pause");
    expect(r.staff.fullName).toBe("Carlos (Sala)");
    expect(r.entry.action).toBe("pause");
  });

  it("corrige una jornada con motivo, sin solapes, y deja el total bien", async () => {
    const { buildWorkSessions, sessionIdOf } = await import("../../domain/timeReport");
    const repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
    const week = await repo.listTimeEntries({ from: new Date(NOW - 7 * 86_400_000).toISOString(), to: new Date(NOW).toISOString(), staffId: "s1" });
    const closed = buildWorkSessions(week, NOW).filter((s) => s.end !== null);
    const target = closed[0];
    const start = Date.parse(target.start);
    const base = { sessionId: sessionIdOf(target), staffId: "s1", start: target.start, end: new Date(start + 8 * 3_600_000).toISOString(), breakMinutes: 30 };
    await expect(repo.correctWorkSession({ ...base, reason: "ok" })).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.correctWorkSession({ ...base, breakMinutes: 9999, reason: "salió tarde" })).rejects.toMatchObject({ code: "invalid" });
    await repo.correctWorkSession({ ...base, reason: "Salió más tarde y no fichó" });
    const after = buildWorkSessions(
      await repo.listTimeEntries({ from: new Date(NOW - 7 * 86_400_000).toISOString(), to: new Date(NOW).toISOString(), staffId: "s1" }),
      NOW,
    ).find((s) => s.start === target.start)!;
    expect(after.workedMinutes).toBe(7 * 60 + 30);
    expect(after.breakMinutes).toBe(30);
    expect(after.correctionReason).toBe("Salió más tarde y no fichó");
    // Una jornada nueva encima de otra se rechaza.
    await expect(
      repo.correctWorkSession({ staffId: "s1", start: target.start, end: new Date(start + 3_600_000).toISOString(), breakMinutes: 0, reason: "no fichó" }),
    ).rejects.toMatchObject({ code: "conflict" });
  });
});
