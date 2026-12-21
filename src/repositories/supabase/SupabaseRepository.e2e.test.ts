/**
 * Prueba de punta a punta de SupabaseRepository contra una API PostgREST real con el esquema
 * del proyecto (réplica + migración). Solo se ejecuta con TF_E2E_REST_URL y TF_E2E_JWT_SECRET
 * (ver scripts/test-e2e-supabase.sh); sin ellas se omite.
 */
import { createHmac } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { FloorElement } from "../../domain/types";
import { RepositoryError } from "../Repository";
import { SupabaseRepository } from "./SupabaseRepository";
import { SupabaseGuestMenu } from "./SupabaseGuestMenu";

const URL_ = process.env.TF_E2E_REST_URL;
const SECRET = process.env.TF_E2E_JWT_SECRET;

const b64 = (v: object | Buffer) => (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600, ...claims });
  return `${head}.${body}.${b64(createHmac("sha256", SECRET!).update(`${head}.${body}`).digest())}`;
}
const client = (claims: Record<string, unknown>): SupabaseClient =>
  createClient(URL_!, "publishable-de-prueba", { accessToken: async () => jwt(claims) });

const OWNER = { sub: "00000000-0000-0000-0000-0000000000a1", email: "dueno@bar-e2e.es" };
const PHONE = { sub: "00000000-0000-0000-0000-0000000000d1", is_anonymous: true };

describe.skipIf(!URL_ || !SECRET)("SupabaseRepository contra el esquema real (PostgREST)", () => {
  it("recorre alta, plano, comanda, cobro, fichaje, cierre y QR", async () => {
    // Alta del local con código de activación.
    const ownerDb = client(OWNER);
    const act = await ownerDb.rpc("activate_restaurant", {
      p_code: "TF-E2E0-0001", p_name: "Bar E2E", p_owner_name: "Ana", p_manager_pin: "9182",
    });
    expect(act.error).toBeNull();
    expect(act.data).toEqual(expect.objectContaining({ ok: true }));
    const rid = (act.data as { restaurant_id: string }).restaurant_id;
    const owner = new SupabaseRepository(ownerDb, rid, { linkBaseUrl: "https://turnofacil.es" });

    const restaurant = await owner.updateSettings({ alertMinutes: 9, hasKitchenDisplay: true });
    expect(restaurant).toMatchObject({ name: "Bar E2E", alertMinutes: 9 });

    // Plano: dos mesas y una pared.
    const [zone] = await owner.listZones();
    const el = (label: string, shape: FloorElement["shape"], x: number): FloorElement => ({
      id: `nuevo-${label}`, zoneId: zone.id, label, shape, style: "standard", seats: shape === "wall" ? 0 : 4,
      xPct: x, yPct: 20, wPct: 12, hPct: 12, rotationDeg: 0, status: "free",
    });
    const floor = await owner.saveFloorLayout(zone.id, [el("M1", "square", 10), el("M2", "circle", 30), el("Pared", "wall", 60)]);
    expect(floor.map((e) => e.label).sort()).toEqual(["M1", "M2", "Pared"]);
    const m1 = floor.find((e) => e.label === "M1")!;
    const m2 = floor.find((e) => e.label === "M2")!;

    // Color de mesa y transparencia de la foto de fondo (la subida a Storage no existe en local).
    const colored = await owner.saveFloorLayout(zone.id, floor.map((e) => (e.id === m2.id ? { ...e, style: "terracotta" } : e)));
    expect(colored.find((e) => e.id === m2.id)?.style).toBe("terracotta");
    expect(await owner.setZoneBackground(zone.id, { opacity: 40 })).toMatchObject({ backgroundOpacity: 40, backgroundUrl: null });
    await expect(owner.setZoneBackground(zone.id, { opacity: 5 })).rejects.toMatchObject({ code: "invalid" });

    // Carta y equipo.
    const cana = await owner.upsertMenuItem({ name: "Caña", category: "drinks", priceCents: 260, station: "bar" });
    const bravas = await owner.upsertMenuItem({ name: "Bravas", category: "tapas", priceCents: 750, station: "kitchen" });
    const carlos = await owner.upsertStaff({ fullName: "Carlos", role: "waiter" });
    await owner.setStaffPin(carlos.id, "4821");
    const staff = await owner.listStaff();
    expect(staff.map((s) => s.fullName).sort()).toEqual(["Ana", "Carlos"]);

    // QR impreso de sala: el móvil lo canjea (sesión anónima) y queda como camarero.
    const printed = await owner.getPrintedLink("waiter");
    expect(printed?.link.expiresAt).toBeNull();
    const phoneDb = client(PHONE);
    const redeem = await phoneDb.rpc("redeem_device_link", { p_token: printed!.token, p_label: "Móvil de Carlos" });
    expect((redeem.data as { status: string }).status).toBe("bound");
    const phone = new SupabaseRepository(phoneDb, rid);
    expect((await phone.verifyPin("4821"))?.fullName).toBe("Carlos");
    expect(await phone.verifyPin("0000")).toBeNull();

    // Comanda: 2 cañas + 1 bravas; borrador, envío, KDS.
    await phone.addLine(m1.id, cana.id, { staffId: carlos.id });
    await phone.addLine(m1.id, cana.id, { staffId: carlos.id });
    let ticket = await phone.addLine(m1.id, bravas.id, { note: "poco hechas", staffId: carlos.id });
    expect(ticket.lines.map((l) => [l.name, l.qty, l.status, l.note])).toEqual([
      ["Caña", 2, "draft", null],
      ["Bravas", 1, "draft", "poco hechas"],
    ]);
    expect((await phone.listFloorElements(zone.id)).find((e) => e.id === m1.id)?.status).toBe("occupied");
    await expect(phone.checkoutTable({ tableId: m1.id, method: "card", tipCents: 0 })).rejects.toThrow(/sin enviar/);
    ticket = await phone.sendDraftLines(m1.id);
    expect(ticket.lines.every((l) => l.status === "sent" && l.sentAt)).toBe(true);
    expect(ticket.lastSentAt).not.toBeNull();
    await expect(phone.setDraftLineQty(ticket.lines[0].id, 5)).rejects.toThrow(/ya se envió/);
    await phone.markLineReady(ticket.lines[1].id);
    await phone.reopenLine(ticket.lines[1].id);
    await phone.markLineReady(ticket.lines[1].id);
    expect((await phone.getOpenTicket(m1.id))?.lines.map((l) => l.status)).toEqual(["sent", "ready"]);

    // Unión de mesas y cobro mixto con propina (lo deshace).
    const group = await phone.createTableGroup([m1.id, m2.id]);
    expect(group.memberIds).toEqual([m1.id, m2.id]);
    const payment = await phone.checkoutTable({
      tableId: m1.id, method: "mixed", tipCents: 130, cardCents: 1000, cashGivenCents: 500, staffId: carlos.id,
      clientOpId: "op-e2e-1",
    });
    expect(payment).toMatchObject({ method: "mixed", subtotalCents: 1270, tipCents: 130, cardCents: 1000, cashCents: 400, totalCents: 1400, tableLabel: "M1" });
    expect(await phone.listTableGroups()).toEqual([]);
    expect(await phone.getOpenTicket(m1.id)).toBeNull();
    expect(await phone.getCashSummary()).toMatchObject({ cardCents: 1000, cashCents: 400, tipsCents: 130, closedTables: 1 });

    // Histórico de pedidos: el cobro con sus líneas, para revisarlo o reimprimir el ticket.
    const history = await owner.listClosedOrders({ from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString() });
    expect(history).toHaveLength(1);
    expect(history[0].payment).toMatchObject({ id: payment.id, totalCents: 1400 });
    expect(history[0].lines.reduce((a, l) => a + l.priceCents * l.qty, 0)).toBe(1270);

    // Extras, tiempos, invitación con PIN de gerente, descuento y cuenta dividida.
    const burger = await owner.upsertMenuItem({
      name: "Hamburguesa", category: "food", priceCents: 1200, station: "kitchen", allergens: ["gluten", "milk"], course: 2,
      modifierGroups: [
        { id: "punto", name: "Punto", min: 1, max: 1, options: [{ id: "poco", name: "Poco hecha", priceCents: 0 }, { id: "hecha", name: "Hecha", priceCents: 0 }] },
        { id: "extras", name: "Extras", min: 0, max: 2, options: [{ id: "queso", name: "Queso", priceCents: 150 }, { id: "bacon", name: "Bacon", priceCents: 200 }] },
      ],
    });
    expect(burger).toMatchObject({ allergens: ["gluten", "milk"], course: 2 });
    await expect(phone.addLine(m2.id, burger.id)).rejects.toThrow(/punto/i);
    const mods = [{ groupId: "punto", optionId: "poco" }, { groupId: "extras", optionId: "queso" }];
    await phone.addLine(m2.id, burger.id, { modifiers: mods });
    await phone.addLine(m2.id, burger.id, { modifiers: mods });
    await phone.addLine(m2.id, cana.id);
    let t2 = await phone.setGuests(m2.id, 2);
    expect(t2.guests).toBe(2);
    expect(t2.lines[0]).toMatchObject({ qty: 2, priceCents: 1350, course: 2, allergens: ["gluten", "milk"] });
    t2 = await phone.sendDraftLines(m2.id);
    expect(t2.lines.map((l) => l.firedAt !== null)).toEqual([false, true]);
    t2 = await phone.fireCourse(m2.id, 2);
    expect(t2.lines.every((l) => l.firedAt !== null)).toBe(true);
    await phone.markLineServed(t2.lines[1].id);
    await expect(phone.adjustLine({ lineId: t2.lines[1].id, action: "comp", reason: "cliente habitual" })).rejects.toThrow(/PIN de un gerente/);
    await expect(phone.adjustLine({ lineId: t2.lines[1].id, action: "comp", reason: "cliente habitual", managerPin: "4821" })).rejects.toThrow(/PIN de gerente incorrecto/);
    t2 = await phone.adjustLine({ lineId: t2.lines[1].id, action: "comp", reason: "cliente habitual", managerPin: "9182" });
    expect(t2.lines[1]).toMatchObject({ compReason: "cliente habitual", servedAt: expect.any(String) });
    t2 = await owner.setDiscount({ tableId: m2.id, pct: 10, reason: "amigos" });
    expect(t2.discountPct).toBe(10);
    // 2 × 13,50 = 27,00 − 10 % = 24,30: una hamburguesa (12,15) y el resto.
    const half = await phone.checkoutTable({ tableId: m2.id, method: "card", tipCents: 0, part: { lines: [{ lineId: t2.lines[0].id, qty: 1 }] } });
    expect(half.subtotalCents).toBe(1215);
    expect((await phone.getOpenTicket(m2.id))).toMatchObject({ paidCents: 1215 });
    const rest = await phone.checkoutTable({ tableId: m2.id, method: "cash", tipCents: 0, cashGivenCents: 2000 });
    expect(rest.subtotalCents).toBe(1215);
    expect(await phone.getOpenTicket(m2.id)).toBeNull();

    // Reservas: el camarero apunta una y sienta a alguien de la lista de espera.
    const soon = new Date(Date.now() + 3 * 3_600_000).toISOString();
    const booking = await phone.upsertReservation({ kind: "booking", name: "García", partySize: 4, at: soon, tableIds: [m1.id], phone: "600 111 222" });
    expect(booking).toMatchObject({ status: "booked", phone: "600 111 222", tableIds: [m1.id] });
    await expect(phone.upsertReservation({ kind: "booking", name: "Otro", partySize: 2, at: soon, tableIds: [m1.id] })).rejects.toThrow(/ya está reservada/);
    const walkin = await phone.upsertReservation({ kind: "walkin", name: "Ana", partySize: 3, at: new Date().toISOString() });
    expect(walkin.status).toBe("waiting");
    await owner.setTableStatus(m2.id, "free");
    const seated = await phone.seatReservation(walkin.id, m2.id);
    expect(seated).toMatchObject({ status: "seated", tableIds: [m2.id] });
    expect((await phone.getOpenTicket(m2.id))?.guests).toBe(3);
    const today = await owner.listReservations({ from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 6 * 3_600_000).toISOString() });
    expect(today.map((r) => [r.name, r.status])).toEqual([["García", "booked"], ["Ana", "seated"]]);
    expect((await phone.setReservationStatus(booking.id, "cancelled")).status).toBe("cancelled");
    // Deja M2 como estaba.
    await owner.setTableStatus(m2.id, "free");

    // Carta QR: el cliente (sin sesión, rol anon) pide desde su mesa (M2, ya abierta) y la sala lo acepta.
    const links = await owner.listTableMenuLinks();
    const m2Link = links.find((l) => l.tableId === m2.id)!;
    expect(m2Link.url).toBe(`https://turnofacil.es/carta?t=${m2Link.token}`);
    expect(links.some((l) => l.tableId === floor.find((e) => e.label === "Pared")!.id)).toBe(false);
    await expect(phone.listTableMenuLinks()).rejects.toThrow(/Solo el gerente/);
    const guest = new SupabaseGuestMenu(client({ role: "anon" }));
    const gmenu = await guest.loadGuestMenu(m2Link.token);
    expect(gmenu).toMatchObject({ restaurantName: "Bar E2E", tableLabel: "M2", mode: "confirm" });
    expect(gmenu.items.map((i) => i.name)).toEqual(expect.arrayContaining(["Caña", "Bravas"]));
    await expect(guest.loadGuestMenu("no-existe-000000000")).rejects.toThrow(/no es válido/);
    const gorder = await guest.submitGuestOrder(m2Link.token, { items: [{ menuItemId: cana.id, qty: 2, modifiers: [], note: "sin espuma" }], note: null, clientOpId: "e2e-1" });
    expect(gorder.status).toBe("pending");
    await guest.callStaff(m2Link.token, "waiter");
    const pendingReq = await phone.listGuestRequests();
    expect(pendingReq.map((r) => r.kind).sort()).toEqual(["order", "waiter"]);
    expect(pendingReq.find((r) => r.kind === "order")!.items).toMatchObject([{ name: "Caña", qty: 2, unitPriceCents: 260, note: "sin espuma" }]);
    await phone.resolveGuestRequest(gorder.requestId, "accept", { staffId: carlos.id });
    await phone.resolveGuestRequest(pendingReq.find((r) => r.kind === "waiter")!.id, "done");
    expect(await guest.guestRequestStatus(m2Link.token, [gorder.requestId])).toEqual([{ id: gorder.requestId, status: "accepted" }]);
    const m2Ticket = (await phone.getOpenTicket(m2.id))!;
    expect(m2Ticket.lines.filter((l) => l.name === "Caña" && l.qty === 2 && l.status === "sent" && l.note === "sin espuma")).toHaveLength(1);
    expect(await phone.listGuestRequests()).toEqual([]);
    const renewed = await owner.renewTableMenuLink(m2.id);
    await expect(guest.loadGuestMenu(m2Link.token)).rejects.toThrow(/no es válido/);
    expect((await guest.loadGuestMenu(renewed.token)).tableLabel).toBe("M2");
    expect((await owner.updateSettings({ guestOrdering: "off" })).guestOrdering).toBe("off");
    await expect(guest.loadGuestMenu(renewed.token)).rejects.toThrow(/no está disponible/);
    await owner.updateSettings({ guestOrdering: "confirm" });

    // Fichaje: entrada, pausa, reanudar, salida.
    const t0 = new Date(Date.now() - 60_000).toISOString();
    for (const a of ["in", "pause", "resume", "out"] as const) expect((await phone.clock(carlos.id, a)).action).toBe(a);
    await expect(phone.clock(carlos.id, "out")).rejects.toThrow(/No se puede fichar/);
    const entries = await phone.listTimeEntries({ from: t0, to: new Date(Date.now() + 60_000).toISOString(), staffId: carlos.id });
    expect(entries.map((e) => e.action)).toEqual(["in", "pause", "resume", "out"]);

    // Kiosco: PIN y fichaje en un paso; corrección del gerente con motivo.
    await expect(phone.clockByPin("0000", "in")).rejects.toThrow(/PIN no válido/);
    const kiosk = await phone.clockByPin("4821", "in");
    expect(kiosk.staff.id).toBe(carlos.id);
    await phone.clockByPin("4821", "out");
    const sessionEntries = await owner.listTimeEntries({ from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString(), staffId: carlos.id });
    const firstIn = sessionEntries.find((e) => e.action === "in")!;
    await expect(
      phone.correctWorkSession({ sessionId: firstIn.id, staffId: carlos.id, start: new Date(Date.now() - 50 * 60_000).toISOString(), end: new Date(Date.now() - 40 * 60_000).toISOString(), breakMinutes: 0, reason: "prueba de camarero" }),
    ).rejects.toThrow(/Solo el gerente/);
    await owner.correctWorkSession({
      staffId: carlos.id, start: new Date(Date.now() - 30 * 3_600_000).toISOString(), end: new Date(Date.now() - 24 * 3_600_000).toISOString(),
      breakMinutes: 20, reason: "Ayer no fichó",
    });
    const yesterday = await owner.listTimeEntries({ from: new Date(Date.now() - 31 * 3_600_000).toISOString(), to: new Date(Date.now() - 23 * 3_600_000).toISOString(), staffId: carlos.id });
    expect(yesterday.find((e) => e.action === "in")?.correctionReason).toBe("Ayer no fichó");

    // Cuadrante: el gerente asigna turnos; el camarero lo ve pero no lo cambia.
    const shift = await owner.upsertRotaShift({ staffId: carlos.id, date: "2027-01-04", slot: "night" });
    expect(shift).toMatchObject({ date: "2027-01-04", slot: "night" });
    await expect(owner.upsertRotaShift({ staffId: carlos.id, date: "2027-01-04", slot: "night" })).rejects.toThrow(/ya tiene ese turno/);
    expect((await phone.listRotaShifts({ from: "2027-01-04", to: "2027-01-10" })).map((s) => s.id)).toEqual([shift.id]);
    await expect(phone.upsertRotaShift({ staffId: carlos.id, date: "2027-01-05", slot: "morning" })).rejects.toBeInstanceOf(RepositoryError);

    // Cambio de turno: Carlos lo pide con su PIN; el gerente lo aprueba y el turno pasa al dueño.
    const boss = (await owner.listStaff()).find((s) => s.role === "owner")!;
    await expect(phone.requestShiftSwap({ pin: "0000", shiftId: shift.id, toStaffId: boss.id, note: "" })).rejects.toThrow(/PIN no válido/);
    const asked = await phone.requestShiftSwap({ pin: "4821", shiftId: shift.id, toStaffId: boss.id, note: "Boda de mi prima" });
    expect(asked.swap).toMatchObject({ toStaffId: boss.id, note: "Boda de mi prima" });
    await expect(phone.resolveShiftSwap({ shiftId: shift.id, approve: true, toStaffId: boss.id })).rejects.toThrow(/Solo el gerente/);
    const moved = await owner.resolveShiftSwap({ shiftId: shift.id, approve: true, toStaffId: boss.id });
    expect(moved).toMatchObject({ staffId: boss.id, swap: null, date: "2027-01-04", slot: "night" });

    // El camarero no edita el plano ni cierra caja.
    await expect(phone.deleteFloorElement(m2.id)).rejects.toBeInstanceOf(RepositoryError);
    await expect(phone.closeShift("equal")).rejects.toThrow(/Solo el gerente/);

    // Cierre de caja con reparto de propinas y caja nueva.
    const closure = await owner.closeShift("equal");
    expect(closure.allocations.reduce((s, a) => s + a.shareCents, 0)).toBe(130);
    expect(closure.shift.closedAt).not.toBeNull();
    expect(await owner.getCashSummary()).toMatchObject({ cardCents: 0, cashCents: 0, closedTables: 0 });

    // Quitar del plano: M1 (con historial) se archiva, la pared se borra.
    await owner.deleteFloorElement(m1.id);
    await owner.saveFloorLayout(zone.id, (await owner.listFloorElements(zone.id)).filter((e) => e.label !== "Pared"));
    expect((await owner.listFloorElements(zone.id)).map((e) => e.label)).toEqual(["M2"]);
    expect(await owner.listShiftPayments(closure.shift.id)).toHaveLength(3);

    // Dispositivos: el gerente ve el móvil y lo desconecta; el móvil pierde el acceso.
    const devices = await owner.listDevices();
    expect(devices.map((d) => [d.label, d.role, d.linkId])).toEqual([["Móvil de Carlos", "waiter", printed!.link.id]]);
    const temp = await owner.createTemporaryLink({ role: "kitchen", label: "Tablet cocina", ttlMinutes: 60 });
    expect((await owner.listDeviceLinks()).map((l) => l.id)).toContain(temp.link.id);
    await owner.revokeDevice(devices[0].id);
    await expect(phone.getRestaurant()).rejects.toBeInstanceOf(RepositoryError);
  }, 30_000);
});
