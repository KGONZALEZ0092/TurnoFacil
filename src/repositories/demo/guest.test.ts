import { beforeEach, describe, expect, it } from "vitest";
import { GUEST_MAX_UNITS, addToCart, guestRequestTotal, validateGuestCart } from "../../domain/guest";
import { DemoMemoryRepository } from "./DemoMemoryRepository";
import { createDemoState } from "./seed";

const NOW = Date.parse("2026-12-20T19:00:00Z");

describe("carta QR y pedidos del cliente", () => {
  let now: number;
  let repo: DemoMemoryRepository;
  beforeEach(() => {
    now = NOW;
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => now });
  });

  it("valida el carrito contra la carta: precio con extras, cantidades y productos agotados", async () => {
    const menu = await repo.listMenuItems({ includeUnavailable: true });
    expect(validateGuestCart([], menu).ok).toBe(false);
    expect(validateGuestCart([{ menuItemId: "d1", qty: 11, modifiers: [], note: null }], menu).ok).toBe(false);
    expect(validateGuestCart([{ menuItemId: "nope", qty: 1, modifiers: [], note: null }], menu).ok).toBe(false);
    const many = ["d1", "d2", "d3", "d4"].map((id) => ({ menuItemId: id, qty: 10, modifiers: [], note: null }));
    expect(validateGuestCart(many, menu)).toMatchObject({ ok: false, error: expect.stringContaining(String(GUEST_MAX_UNITS)) });
    const ok = validateGuestCart([{ menuItemId: "d1", qty: 2, modifiers: [], note: " sin espuma " }], menu);
    expect(ok).toMatchObject({ ok: true, totalCents: 520, items: [{ name: "Caña Estrella", note: "sin espuma" }] });
    // Un producto con opción obligatoria no se puede pedir sin elegirla.
    const required = menu.find((m) => m.modifierGroups.some((g) => g.min > 0))!;
    expect(validateGuestCart([{ menuItemId: required.id, qty: 1, modifiers: [], note: null }], menu).ok).toBe(false);
  });

  it("el carrito junta lo igual y separa lo distinto", () => {
    let cart = addToCart([], { menuItemId: "d1", qty: 1, modifiers: [], note: null });
    cart = addToCart(cart, { menuItemId: "d1", qty: 2, modifiers: [], note: null });
    cart = addToCart(cart, { menuItemId: "d1", qty: 1, modifiers: [], note: "sin hielo" });
    expect(cart.map((c) => c.qty)).toEqual([3, 1]);
  });

  it("el cliente ve la carta de su mesa; un token falso o la carta desactivada no muestran nada", async () => {
    const menu = await repo.loadGuestMenu("mesa-m3");
    expect(menu).toMatchObject({ restaurantName: "Bar La Esquina", tableLabel: "M3", mode: "confirm" });
    expect(menu.items.every((i) => i.active)).toBe(true);
    await expect(repo.loadGuestMenu("inventado")).rejects.toThrow(/no es válido/);
    await repo.updateSettings({ guestOrdering: "off" });
    await expect(repo.loadGuestMenu("mesa-m3")).rejects.toThrow(/no está disponible/);
  });

  it("con confirmación: el pedido espera al camarero y al aceptarlo va a la comanda ya enviado", async () => {
    const r = await repo.submitGuestOrder("mesa-m5", { items: [{ menuItemId: "d1", qty: 2, modifiers: [], note: null }], note: "somos 2", clientOpId: "op1" });
    expect(r.status).toBe("pending");
    expect(await repo.getOpenTicket("m5")).toBeNull();
    // Reintento con el mismo id: no se duplica.
    expect((await repo.submitGuestOrder("mesa-m5", { items: [{ menuItemId: "d1", qty: 2, modifiers: [], note: null }], note: null, clientOpId: "op1" })).requestId).toBe(r.requestId);
    const pending = await repo.listGuestRequests();
    const mine = pending.find((p) => p.id === r.requestId)!;
    expect(guestRequestTotal(mine)).toBe(520);
    await repo.resolveGuestRequest(r.requestId, "accept", { staffId: "s1" });
    const t = (await repo.getOpenTicket("m5"))!;
    expect(t.lines).toMatchObject([{ name: "Caña Estrella", qty: 2, status: "sent" }]);
    expect(t.waiterStaffId).toBe("s1");
    expect(await repo.guestRequestStatus("mesa-m5", [r.requestId])).toEqual([{ id: r.requestId, status: "accepted" }]);
    await expect(repo.resolveGuestRequest(r.requestId, "reject")).rejects.toThrow(/ya la ha atendido/);
  });

  it("rechazar no toca la comanda", async () => {
    const r = await repo.submitGuestOrder("mesa-m5", { items: [{ menuItemId: "d2", qty: 1, modifiers: [], note: null }], note: null, clientOpId: "x" });
    await repo.resolveGuestRequest(r.requestId, "reject");
    expect(await repo.getOpenTicket("m5")).toBeNull();
    expect((await repo.guestRequestStatus("mesa-m5", [r.requestId]))[0].status).toBe("rejected");
  });

  it("directo a cocina solo si la mesa ya está abierta; si no, lo confirma sala", async () => {
    await repo.updateSettings({ guestOrdering: "direct" });
    const empty = await repo.submitGuestOrder("mesa-m5", { items: [{ menuItemId: "d1", qty: 1, modifiers: [], note: null }], note: null, clientOpId: "a" });
    expect(empty.status).toBe("pending");
    const open = await repo.submitGuestOrder("mesa-m1", { items: [{ menuItemId: "d1", qty: 1, modifiers: [], note: null }], note: null, clientOpId: "b" });
    expect(open.status).toBe("accepted");
    const m1 = (await repo.getOpenTicket("m1"))!;
    expect(m1.lines.filter((l) => l.name === "Caña Estrella" && l.status === "sent").length).toBeGreaterThan(0);
  });

  it("solo ver la carta: no deja pedir, pero sí llamar al camarero", async () => {
    await repo.updateSettings({ guestOrdering: "menu" });
    await expect(repo.submitGuestOrder("mesa-m5", { items: [{ menuItemId: "d1", qty: 1, modifiers: [], note: null }], note: null, clientOpId: "a" })).rejects.toThrow(/al camarero/);
    await repo.callStaff("mesa-m5", "waiter");
    await repo.callStaff("mesa-m5", "waiter"); // no se duplica
    expect((await repo.listGuestRequests()).filter((r) => r.tableId === "m5" && r.kind === "waiter")).toHaveLength(1);
  });

  it("pedir la cuenta marca la mesa ocupada como «cuenta pedida»", async () => {
    await repo.callStaff("mesa-m1", "bill");
    expect((await repo.listFloorElements()).find((e) => e.id === "m1")!.status).toBe("bill_requested");
    const req = (await repo.listGuestRequests()).find((r) => r.tableId === "m1" && r.kind === "bill")!;
    await repo.resolveGuestRequest(req.id, "done");
    expect((await repo.listGuestRequests()).some((r) => r.id === req.id)).toBe(false);
  });

  it("limita los pedidos sin confirmar y las peticiones seguidas por mesa", async () => {
    const order = (op: string) => repo.submitGuestOrder("mesa-m5", { items: [{ menuItemId: "d1", qty: 1, modifiers: [], note: null }], note: null, clientOpId: op });
    await order("1");
    await order("2");
    await order("3");
    await expect(order("4")).rejects.toThrow(/sin confirmar/);
    now += 11 * 60_000;
    for (const r of await repo.listGuestRequests()) if (r.tableId === "m5") await repo.resolveGuestRequest(r.id, "reject");
    for (let i = 0; i < 8; i++) await repo.callStaff("mesa-m5", i % 2 ? "waiter" : "bill").then(async () => {
      for (const r of await repo.listGuestRequests()) if (r.tableId === "m5") await repo.resolveGuestRequest(r.id, "done");
    });
    await expect(repo.callStaff("mesa-m5", "waiter")).rejects.toThrow(/Demasiadas/);
  });

  it("renovar el QR de una mesa invalida el anterior y descarta lo pendiente", async () => {
    const r = await repo.submitGuestOrder("mesa-m3", { items: [{ menuItemId: "d1", qty: 1, modifiers: [], note: null }], note: null, clientOpId: "z" });
    const fresh = await repo.renewTableMenuLink("m3");
    expect(fresh.url).toContain(`/carta?t=${fresh.token}`);
    await expect(repo.loadGuestMenu("mesa-m3")).rejects.toThrow(/no es válido/);
    expect((await repo.loadGuestMenu(fresh.token)).tableLabel).toBe("M3");
    expect((await repo.listGuestRequests()).some((x) => x.id === r.requestId)).toBe(false);
    const links = await repo.listTableMenuLinks();
    expect(links.find((l) => l.tableId === "m3")!.token).toBe(fresh.token);
    expect(links.some((l) => l.tableId === "c1" || l.tableId === "w1")).toBe(false); // columnas y paredes no
  });

  it("un local nuevo crea los QR de mesa al pedirlos", async () => {
    const r = new DemoMemoryRepository({ now: () => NOW });
    const code = r.issueActivationCode();
    await r.activateRestaurant({ activationCode: code, restaurantName: "Chiringuito Sol", ownerName: "Pepa", ownerEmail: "pepa@example.com", managerPin: "8264" });
    const links = await r.listTableMenuLinks();
    expect(links.length).toBeGreaterThan(0);
    expect(links[0].token).toMatch(/^[a-z2-9]{18}$/);
    expect((await r.loadGuestMenu(links[0].token)).restaurantName).toBe("Chiringuito Sol");
  });
});
