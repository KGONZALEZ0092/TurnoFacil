import { beforeEach, describe, expect, it } from "vitest";
import { isLate, nextBookingByTable, suggestTables, validateReservation } from "../../domain/reservations";
import { DemoMemoryRepository } from "./DemoMemoryRepository";
import { createDemoState } from "./seed";

const NOW = Date.parse("2026-12-20T19:00:00Z");
const iso = (minFromNow: number) => new Date(NOW + minFromNow * 60_000).toISOString();
const day = { from: iso(-6 * 60), to: iso(6 * 60) };

describe("reservas y lista de espera", () => {
  let repo: DemoMemoryRepository;
  beforeEach(() => {
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
  });

  it("valida nombre, personas, hora y teléfono", () => {
    expect(validateReservation({ kind: "booking", name: " ", partySize: 2, at: iso(60) }, NOW).ok).toBe(false);
    expect(validateReservation({ kind: "booking", name: "Ana", partySize: 0, at: iso(60) }, NOW).ok).toBe(false);
    expect(validateReservation({ kind: "booking", name: "Ana", partySize: 2, at: iso(-120) }, NOW).ok).toBe(false);
    expect(validateReservation({ kind: "booking", name: "Ana", partySize: 2, at: iso(60), phone: "12" }, NOW).ok).toBe(false);
    expect(validateReservation({ kind: "booking", name: "  Ana  López ", partySize: 2, at: iso(60), phone: "600-11-22-33" }, NOW)).toMatchObject({
      ok: true,
      value: { name: "Ana López", phone: "600112233", durationMin: 90 },
    });
  });

  it("lista el día y toda la lista de espera; marca las que llegan tarde", async () => {
    const list = await repo.listReservations(day);
    expect(list.map((r) => r.name)).toEqual(expect.arrayContaining(["Familia García", "Pedro", "Lucía", "Ana"]));
    expect(list.some((r) => r.name === "Cumpleaños Andrea")).toBe(false); // es mañana
    expect(isLate(list.find((r) => r.name === "Pedro")!, NOW)).toBe(true);
    expect(nextBookingByTable(list, NOW).get("m4")?.name).toBe("Familia García");
  });

  it("no deja reservar una mesa ya reservada a esa hora", async () => {
    const garcia = (await repo.listReservations(day)).find((r) => r.name === "Familia García")!;
    await expect(repo.upsertReservation({ kind: "booking", name: "Otro", partySize: 4, at: garcia.at, tableIds: ["m4"] })).rejects.toThrow(/ya está reservada/);
    const later = await repo.upsertReservation({ kind: "booking", name: "Otro", partySize: 4, at: new Date(Date.parse(garcia.at) + 2 * 3_600_000).toISOString(), tableIds: ["m4"] });
    expect(later.status).toBe("booked");
  });

  it("sugiere mesas libres y con sitio, de la más ajustada a la más grande", async () => {
    const list = await repo.listReservations(day);
    const tables = await repo.listFloorElements();
    const s = suggestTables(4, iso(0), 90, tables, list, { now: NOW });
    expect(s.every((t) => t.seats >= 4 && t.status === "free")).toBe(true);
    expect(s.some((t) => t.id === "m5")).toBe(false); // reservada a Pedro
  });

  it("sentar a la lista de espera: mesa ocupada con los comensales", async () => {
    const ana = (await repo.listReservations(day)).find((r) => r.kind === "walkin")!;
    await expect(repo.seatReservation(ana.id, "m1")).rejects.toThrow(/ocupada/);
    const seated = await repo.seatReservation(ana.id, "m5");
    expect(seated).toMatchObject({ status: "seated", tableIds: ["m5"] });
    expect((await repo.getOpenTicket("m5"))?.guests).toBe(3);
    expect((await repo.listFloorElements()).find((t) => t.id === "m5")?.status).toBe("occupied");
    await expect(repo.seatReservation(ana.id, "m4")).rejects.toThrow(/ya no está pendiente/);
    expect((await repo.listReservations(day)).some((r) => r.kind === "walkin" && r.status === "waiting")).toBe(false);
  });

  it("no vino / cancelar / volver a activar", async () => {
    const pedro = (await repo.listReservations(day)).find((r) => r.name === "Pedro")!;
    expect((await repo.setReservationStatus(pedro.id, "no_show")).status).toBe("no_show");
    expect((await repo.setReservationStatus(pedro.id, "booked")).status).toBe("booked");
    await expect(repo.setReservationStatus(pedro.id, "waiting")).rejects.toThrow();
  });
});
