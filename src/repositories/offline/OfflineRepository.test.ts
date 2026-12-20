import { beforeEach, describe, expect, it } from "vitest";
import { DemoMemoryRepository } from "../demo/DemoMemoryRepository";
import { createDemoState } from "../demo/seed";
import { RepositoryError, type Repository } from "../Repository";
import { memoryStorage, withOfflineQueue, type OfflineStorage } from "./OfflineRepository";

const NOW = Date.parse("2026-12-20T13:00:00.000Z");

/** Repositorio demo con un interruptor de «se cae la red». */
function flaky(inner: Repository) {
  const net = { down: false, calls: 0 };
  const repo = new Proxy(inner, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function" || prop === "subscribe") return typeof value === "function" ? value.bind(target) : value;
      return (...args: unknown[]) => {
        net.calls += 1;
        if (net.down) return Promise.reject(new RepositoryError("network", "Failed to fetch"));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { repo, net };
}

describe("cola offline", () => {
  let server: DemoMemoryRepository;
  let net: { down: boolean; calls: number };
  let storage: OfflineStorage;
  let clock: number;
  const make = () => {
    const f = flaky(server);
    net = f.net;
    return withOfflineQueue(f.repo, { storage, now: () => clock });
  };

  beforeEach(() => {
    clock = NOW;
    server = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => clock });
    storage = memoryStorage();
  });

  it("sin red sirve los datos guardados y encola comanda, envío y cobro; al volver la red los sincroniza una vez", async () => {
    const repo = make();
    // Con red: se guardan las lecturas.
    const menu = await repo.listMenuItems();
    await repo.getRestaurant();
    await repo.listFloorElements("salon");
    await repo.getCashSummary();
    await repo.listShiftPayments();
    expect(await repo.getOpenTicket("m3")).toBeNull();
    const cana = menu.find((m) => m.name.startsWith("Caña"))!;

    net.down = true;
    let ticket = await repo.addLine("m3", cana.id, { staffId: "s1" });
    ticket = await repo.addLine("m3", cana.id, { staffId: "s1" });
    expect(ticket.lines).toHaveLength(1);
    expect(ticket.lines[0]).toMatchObject({ qty: 2, status: "draft" });
    expect((await repo.listFloorElements("salon")).find((e) => e.id === "m3")?.status).toBe("occupied");
    ticket = await repo.sendDraftLines("m3");
    expect(ticket.lines[0].status).toBe("sent");
    const payment = await repo.checkoutTable({ tableId: "m3", method: "cash", tipCents: 0, cashGivenCents: 1000 });
    expect(payment.totalCents).toBe(cana.priceCents * 2);
    expect(await repo.getOpenTicket("m3")).toBeNull();
    expect((await repo.getCashSummary()).closedTables).toBeGreaterThan(0);
    expect(repo.getOfflineStatus().pending).toBe(3);

    // Nada ha llegado al servidor todavía.
    expect(await server.getOpenTicket("m3")).toBeNull();

    // Vuelve la red (pasado el margen tras el último fallo).
    net.down = false;
    clock += 60_000;
    await repo.flush();
    expect(repo.getOfflineStatus()).toMatchObject({ pending: 0, failures: [] });
    const payments = await server.listShiftPayments();
    expect(payments.filter((p) => p.tableLabel === "M3")).toHaveLength(1);
    expect(payments.find((p) => p.tableLabel === "M3")?.totalCents).toBe(cana.priceCents * 2);
    expect(await server.getOpenTicket("m3")).toBeNull();
  });

  it("un cobro cuya respuesta se pierde no se cobra dos veces al reintentar", async () => {
    const repo = make();
    await repo.getRestaurant();
    // La comanda de M1 ya está enviada en la demo. El servidor registra el cobro pero la respuesta no llega.
    const original = server.checkoutTable.bind(server);
    let lost = true;
    server.checkoutTable = async (input) => {
      const p = await original(input);
      if (lost) {
        lost = false;
        throw new RepositoryError("network", "Failed to fetch");
      }
      return p;
    };
    const before = (await server.listShiftPayments()).length;
    const ticket = (await repo.getOpenTicket("m1"))!;
    expect(ticket.lines.every((l) => l.status !== "draft")).toBe(true);
    await repo.checkoutTable({ tableId: "m1", method: "card", tipCents: 0 });
    clock += 60_000;
    await repo.flush();
    expect((await server.listShiftPayments()).length).toBe(before + 1);
    expect(repo.getOfflineStatus().pending).toBe(0);
  });

  it("el fichaje sin red se ve al momento y se sincroniza con su hora real", async () => {
    const repo = make();
    await repo.listStaff();
    await repo.listTimeEntries({ from: new Date(NOW - 3_600_000 * 48).toISOString(), to: new Date(NOW).toISOString() });
    net.down = true;
    clock += 5 * 60_000;
    const at = new Date(clock).toISOString();
    await repo.clock("s2", "pause");
    // Sin red, la pantalla de fichajes (con un rango nuevo cada vez) ya lo muestra.
    const seen = await repo.listTimeEntries({ from: new Date(NOW - 3_600_000 * 48).toISOString(), to: new Date(clock + 60_000).toISOString() });
    expect(seen.filter((e) => e.staffId === "s2").at(-1)).toMatchObject({ action: "pause", at });
    expect(seen.some((e) => e.staffId === "s1")).toBe(true);
    clock += 20 * 60_000;
    net.down = false;
    await repo.flush();
    const entries = await server.listTimeEntries({ from: new Date(NOW - 86_400_000).toISOString(), to: new Date(clock).toISOString(), staffId: "s2" });
    expect(entries.at(-1)).toMatchObject({ action: "pause", at });
  });

  it("una pantalla que relee al recibir avisos durante la sincronización no duplica operaciones", async () => {
    const repo = make();
    await repo.listOpenTickets();
    const menu = await repo.listMenuItems();
    net.down = true;
    await repo.addLine("m3", menu[0].id);
    await repo.addLine("m3", menu[0].id);
    net.down = false;
    clock += 60_000;
    // Como useRepoQuery: cada aviso de cambio vuelve a leer (el demo avisa de forma síncrona).
    const reads: Promise<unknown>[] = [];
    const off = repo.subscribe(() => {
      reads.push(repo.listOpenTickets().catch(() => null));
    });
    await repo.flush();
    await Promise.all(reads);
    off();
    const ticket = await server.getOpenTicket("m3");
    expect(ticket?.lines.find((l) => l.menuItemId === menu[0].id)?.qty).toBe(2);
  });

  it("si el servidor rechaza un cambio de la cola, se descarta y se avisa", async () => {
    const repo = make();
    const menu = await repo.listMenuItems();
    await repo.listFloorElements("salon");
    await repo.getOpenTicket("m3");
    net.down = true;
    await repo.addLine("m3", menu[0].id);
    net.down = false;
    // Mientras tanto el gerente quita el producto de la carta.
    await server.deleteMenuItem(menu[0].id);
    clock += 60_000;
    await repo.flush();
    const status = repo.getOfflineStatus();
    expect(status.pending).toBe(0);
    expect(status.failures).toHaveLength(1);
    expect(status.failures[0].label).toContain("M3");
    repo.clearSyncFailures();
    expect(repo.getOfflineStatus().failures).toHaveLength(0);
  });

  it("la cola sobrevive a recargar la app (almacenamiento persistente)", async () => {
    const repo = make();
    const menu = await repo.listMenuItems();
    await repo.getOpenTicket("m3");
    net.down = true;
    await repo.addLine("m3", menu[0].id);
    repo.dispose();

    const reopened = make();
    expect(reopened.getOfflineStatus().pending).toBe(1);
    clock += 60_000;
    await reopened.flush();
    expect((await server.getOpenTicket("m3"))?.lines).toHaveLength(1);
  });

  it("sin red y sin datos guardados, avisa en vez de inventar", async () => {
    const repo = make();
    net.down = true;
    await expect(repo.listStaff()).rejects.toMatchObject({ code: "network" });
    await expect(repo.closeShift("equal")).rejects.toMatchObject({ code: "network" });
  });

  it("modo demo «Probar sin conexión» y utilidades de la demo accesibles", async () => {
    const repo = make();
    await repo.listMenuItems();
    repo.setSimulatedOffline(true);
    expect(repo.getOfflineStatus()).toMatchObject({ online: false, simulated: true });
    const calls = net.calls;
    await repo.listMenuItems();
    expect(net.calls).toBe(calls);
    repo.setSimulatedOffline(false);
    expect(typeof (repo as unknown as DemoMemoryRepository).demoOutbox).toBe("function");
  });
});
