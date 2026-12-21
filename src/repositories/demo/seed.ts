import type { GuestRequest } from "../../domain/guest";
import { makeLine, makeTicket } from "../../domain/order";
import type { Reservation } from "../../domain/reservations";
import { addDays, buildRotaShift, slotTimes, toLocalDate, weekStart, type RotaShift, type ShiftSlot } from "../../domain/rota";
import type {
  BoundDevice,
  Id,
  ManagerBindRequest,
  DeviceLink,
  FloorElement,
  MenuItem,
  Payment,
  Restaurant,
  Shift,
  Staff,
  Ticket,
  TimeEntry,
  Zone,
} from "../../domain/types";

/** Estado completo del local demo "Bar La Esquina". */
export interface DemoState {
  restaurant: Restaurant;
  zones: Zone[];
  elements: FloorElement[];
  groups: { id: string; memberIds: string[]; createdAt: string }[];
  menu: MenuItem[];
  tickets: Ticket[];
  /** Comandas ya cobradas (copia de cómo quedaron al cobrar). */
  closedTickets: Ticket[];
  shift: Shift;
  closedShifts: Shift[];
  payments: Payment[];
  tipAllocations: { shiftId: string; staffId: string; shareCents: number }[];
  staff: Staff[];
  /** Solo en demo: PINs de ejemplo en memoria. En producción se guardan hasheados en servidor. */
  pins: Record<string, string>;
  timeEntries: TimeEntry[];
  /** Cuadrante (turnos planificados). */
  rota: RotaShift[];
  reservations: Reservation[];
  /** QR de la carta por mesa (token) y peticiones de clientes desde ese QR. */
  tableMenuLinks: { tableId: Id; token: string }[];
  guestRequests: GuestRequest[];
  devices: BoundDevice[];
  deviceLinks: (DeviceLink & { token: string })[];
  /** Email del dueño: recibe los códigos para vincular dispositivos de gerente. */
  ownerEmail: string;
  /** Solicitudes del QR de gerente. Solo en demo el código va en claro (en producción, hash). */
  managerRequests: (ManagerBindRequest & { linkId: Id; code: string; attempts: number })[];
  /** Solo en demo: correos «enviados» al dueño, para enseñar el flujo sin email real. */
  outbox: DemoEmail[];
  /** Fallos de PIN seguidos y bloqueo temporal. */
  pinGuard: { failures: number; lockedUntil: number | null };
}

export interface DemoEmail {
  to: string;
  subject: string;
  body: string;
  code: string;
  sentAt: string;
}

export const DEMO_RESTAURANT_ID = "demo-bar-la-esquina";

const minutesAgo = (min: number, now: number) => new Date(now - min * 60_000).toISOString();

function demoReservations(now: number): Reservation[] {
  const r = (over: Partial<Reservation> & Pick<Reservation, "id" | "name" | "partySize" | "at">): Reservation => ({
    kind: "booking", phone: null, durationMin: 90, tableIds: [], note: null, status: "booked", createdAt: minutesAgo(600, now), seatedAt: null, ...over,
  });
  const at = (minFromNow: number) => {
    // Redondeado a cuartos de hora, como se reserva de verdad.
    const d = new Date(now + minFromNow * 60_000);
    d.setMinutes(Math.round(d.getMinutes() / 15) * 15, 0, 0);
    return d.toISOString();
  };
  return [
    r({ id: "res-garcia", name: "Familia García", partySize: 6, at: at(45), tableIds: ["m4"], phone: "600 123 456", note: "Trona para un bebé" }),
    r({ id: "res-pedro", name: "Pedro", partySize: 4, at: minutesAgo(20, now), tableIds: ["m5"], phone: "611 222 333" }),
    r({ id: "res-lucia", name: "Lucía", partySize: 2, at: at(150), note: "Terraza si hace bueno" }),
    r({ id: "res-cumple", name: "Cumpleaños Andrea", partySize: 8, at: at(24 * 60 + 60), phone: "622 444 555", durationMin: 150, note: "Traen tarta" }),
    r({ id: "wait-ana", kind: "walkin", name: "Ana", partySize: 3, at: minutesAgo(8, now), createdAt: minutesAgo(8, now), status: "waiting" }),
  ];
}

/** Plantilla semanal de la demo: persona → turno por día (0 = lunes). */
const DEMO_ROTA: Record<string, Partial<Record<number, ShiftSlot>>> = {
  s1: { 0: "morning", 1: "morning", 2: "morning", 3: "morning", 4: "morning" },
  s2: { 1: "afternoon", 2: "afternoon", 3: "afternoon", 4: "afternoon", 5: "afternoon" },
  s3: { 3: "night", 4: "night", 5: "night", 6: "night" },
  s4: { 0: "morning", 2: "morning", 4: "afternoon", 5: "morning", 6: "afternoon" },
};

/** Cuadrante de la semana pasada, esta y la siguiente, y fichajes de los últimos días según él. */
function demoRotaAndHistory(now: number): { rota: RotaShift[]; history: TimeEntry[] } {
  const rota: RotaShift[] = [];
  const history: TimeEntry[] = [];
  const today = toLocalDate(new Date(now));
  const monday = addDays(weekStart(today), -7);
  for (let day = 0; day < 21; day++) {
    const date = addDays(monday, day);
    for (const [staffId, week] of Object.entries(DEMO_ROTA)) {
      const slot = week[day % 7];
      if (!slot) continue;
      rota.push(buildRotaShift({ staffId, date, slot }, `rota_${staffId}_${date}_${slot}`));
      // Fichajes reales de días pasados (con algún minuto de diferencia y una pausa).
      if (date >= today) continue;
      const { startsAt, endsAt } = slotTimes(date, slot);
      const jitter = ((day * 7 + staffId.charCodeAt(1)) % 11) - 5;
      const start = Date.parse(startsAt) + jitter * 60_000;
      const end = Date.parse(endsAt) + (jitter + 4) * 60_000;
      if (end > now - 8 * 60 * 60_000) continue; // las jornadas de hoy son las del ejemplo de abajo
      const mid = start + (end - start) / 2;
      const id = `teh_${staffId}_${date}`;
      const at = (ms: number) => new Date(ms).toISOString();
      history.push(
        { id: `${id}_in`, staffId, action: "in", at: at(start), correctionReason: null },
        { id: `${id}_p`, staffId, action: "pause", at: at(mid), correctionReason: null },
        { id: `${id}_r`, staffId, action: "resume", at: at(mid + 25 * 60_000), correctionReason: null },
        {
          id: `${id}_out`, staffId, action: "out", at: at(end),
          correctionReason: day === 3 && staffId === "s2" ? "Olvidó fichar la salida; la anota el gerente" : null,
        },
      );
    }
  }
  // Ejemplo de cambio pedido: Carlos pide cambiar su próximo turno (a partir de pasado mañana) con Marta.
  const next = rota.find((r) => r.staffId === "s1" && r.date >= addDays(today, 2));
  if (next) next.swap = { toStaffId: "s3", note: "Tengo médico", requestedAt: new Date(now - 3 * 3_600_000).toISOString() };
  return { rota, history };
}


const DEMO_PRICES: Record<string, [string, number, "bar" | "kitchen"]> = {
  d1: ["Caña Estrella", 260, "bar"],
  d2: ["Copa Rioja", 380, "bar"],
  d3: ["Refresco", 280, "bar"],
  d4: ["Café Solo", 160, "bar"],
  f1: ["Patatas Bravas", 750, "kitchen"],
  f2: ["Croquetas (6u)", 900, "kitchen"],
  f3: ["Tortilla Española", 650, "kitchen"],
  f4: ["Pulpo a la Gallega", 1650, "kitchen"],
};

/**
 * Pedidos ya cobrados: dos en el turno actual y unos cuantos de los tres días anteriores,
 * para que el histórico de pedidos tenga algo que enseñar.
 */
function demoPastOrders(now: number, currentShiftId: string): { tickets: Ticket[]; payments: Payment[] } {
  const orders: { minAgo: number; table: string; staff: string; items: [string, number][]; method: Payment["method"]; tip: number; card?: number }[] = [
    { minAgo: 45, table: "M2", staff: "s1", items: [["d2", 2], ["f4", 1]], method: "card", tip: 200 },
    { minAgo: 25, table: "T2", staff: "s3", items: [["f1", 1], ["f3", 1], ["d1", 1]], method: "cash", tip: 100 },
    { minAgo: 60 * 24 - 30, table: "M1", staff: "s1", items: [["d1", 4], ["f2", 1]], method: "card", tip: 0 },
    { minAgo: 60 * 24 + 40, table: "M4", staff: "s3", items: [["d2", 3], ["f4", 2], ["f1", 1]], method: "mixed", tip: 300, card: 3000 },
    { minAgo: 60 * 24 + 120, table: "Barra", staff: "s3", items: [["d4", 2]], method: "cash", tip: 0 },
    { minAgo: 60 * 48 - 60, table: "T1", staff: "s1", items: [["d3", 2], ["f3", 1], ["f2", 1]], method: "card", tip: 150 },
    { minAgo: 60 * 48 + 30, table: "M3", staff: "s1", items: [["d1", 2], ["f1", 1]], method: "cash", tip: 50 },
    { minAgo: 60 * 72 - 90, table: "M2", staff: "s3", items: [["d2", 2], ["f2", 2], ["f4", 1]], method: "card", tip: 400 },
  ];
  const tickets: Ticket[] = [];
  const payments: Payment[] = [];
  orders.forEach((o, i) => {
    const paidAt = minutesAgo(o.minAgo, now);
    const openedAt = minutesAgo(o.minAgo + 50, now);
    const lines = o.items.map(([menuId, qty], j) => {
      const [name, priceCents, station] = DEMO_PRICES[menuId];
      return makeLine({ id: `hl${i}_${j}`, menuItemId: menuId, name, priceCents, qty, station, status: "ready", sentAt: openedAt, readyAt: minutesAgo(o.minAgo + 35 - ((i + j) % 4) * 4, now), servedAt: openedAt });
    });
    const subtotalCents = lines.reduce((a, l) => a + l.priceCents * l.qty, 0);
    const totalCents = subtotalCents + o.tip;
    const cardCents = o.method === "card" ? totalCents : o.method === "mixed" ? Math.min(o.card ?? 0, totalCents) : 0;
    const shiftId = o.minAgo < 8 * 60 ? currentShiftId : `shift-prev-${Math.floor(o.minAgo / (60 * 24))}`;
    tickets.push(makeTicket({ id: `tk-h${i}`, tableId: "", waiterStaffId: o.staff, openedAt, lastSentAt: openedAt, lines, guests: 1 + ((i * 3) % 4) }));
    payments.push({
      id: `pay_${i + 1}`, shiftId, ticketId: `tk-h${i}`, tableLabel: o.table, method: o.method, subtotalCents, tipCents: o.tip,
      cardCents, cashCents: totalCents - cardCents, totalCents, staffId: o.staff, paidAt,
    });
  });
  return { tickets, payments };
}

/** Producto de la carta con los campos opcionales por defecto. */
const menuItem = (m: Omit<MenuItem, "allergens" | "modifierGroups" | "course"> & Partial<Pick<MenuItem, "allergens" | "modifierGroups" | "course">>): MenuItem => ({
  allergens: [],
  modifierGroups: [],
  course: m.category === "tapas" ? 1 : m.category === "food" ? 2 : null,
  ...m,
});

export function createDemoState(now: number = Date.now()): DemoState {
  const { rota, history } = demoRotaAndHistory(now);
  const el = (e: Omit<FloorElement, "rotationDeg" | "status"> & Partial<Pick<FloorElement, "rotationDeg" | "status">>): FloorElement => ({
    rotationDeg: 0,
    status: "free",
    ...e,
  });

  const shift: Shift = { id: "shift-demo-1", openedAt: minutesAgo(8 * 60, now), closedAt: null, tipSplitMode: null };
  const pastOrders = demoPastOrders(now, shift.id);

  return {
    restaurant: {
      id: DEMO_RESTAURANT_ID,
      name: "Bar La Esquina",
      alertMinutes: 12,
      hasKitchenDisplay: true,
      tipSplitMode: "hours",
      guestOrdering: "confirm",
    },
    zones: [
      { id: "salon", name: "Salón Interior", sortOrder: 0, backgroundUrl: null, backgroundOpacity: 60 },
      { id: "terraza", name: "Terraza", sortOrder: 1, backgroundUrl: null, backgroundOpacity: 60 },
    ],
    elements: [
      el({ id: "m1", zoneId: "salon", label: "M1", shape: "square", style: "standard", seats: 4, xPct: 8, yPct: 12, wPct: 16, hPct: 18, status: "occupied" }),
      el({ id: "m2", zoneId: "salon", label: "M2", shape: "circle", style: "wood", seats: 4, xPct: 30, yPct: 12, wPct: 15, hPct: 19, status: "bill_requested" }),
      el({ id: "m3", zoneId: "salon", label: "M3", shape: "square", style: "standard", seats: 2, xPct: 52, yPct: 12, wPct: 13, hPct: 17 }),
      el({ id: "m4", zoneId: "salon", label: "M4", shape: "rect", style: "standard", seats: 6, xPct: 8, yPct: 44, wPct: 22, hPct: 17 }),
      el({ id: "m5", zoneId: "salon", label: "M5", shape: "square", style: "contrast", seats: 4, xPct: 36, yPct: 44, wPct: 16, hPct: 18 }),
      el({ id: "b1", zoneId: "salon", label: "Barra Principal", shape: "bar", style: "wood", seats: 5, xPct: 68, yPct: 16, wPct: 24, hPct: 11, rotationDeg: 90, status: "occupied" }),
      el({ id: "c1", zoneId: "salon", label: "Columna", shape: "column", style: "contrast", seats: 0, xPct: 58, yPct: 50, wPct: 8, hPct: 11 }),
      el({ id: "w1", zoneId: "salon", label: "Pared", shape: "wall", style: "standard", seats: 0, xPct: 8, yPct: 78, wPct: 56, hPct: 4 }),
      el({ id: "t1", zoneId: "terraza", label: "T1", shape: "circle", style: "wood", seats: 4, xPct: 12, yPct: 18, wPct: 16, hPct: 20, status: "occupied" }),
      el({ id: "t2", zoneId: "terraza", label: "T2", shape: "rect", style: "standard", seats: 6, xPct: 36, yPct: 18, wPct: 24, hPct: 18, status: "cleaning" }),
      el({ id: "bt1", zoneId: "terraza", label: "Barra Terraza", shape: "bar", style: "wood", seats: 4, xPct: 14, yPct: 58, wPct: 34, hPct: 11 }),
    ],
    groups: [],
    menu: [
      menuItem({
        id: "d1", name: "Caña Estrella", category: "drinks", priceCents: 260, station: "bar", active: true, sortOrder: 0, allergens: ["gluten"],
        modifierGroups: [{ id: "g-size", name: "Tamaño", min: 0, max: 1, options: [{ id: "o-doble", name: "Doble", priceCents: 120 }, { id: "o-jarra", name: "Jarra", priceCents: 240 }] }],
      }),
      menuItem({ id: "d2", name: "Copa Rioja", category: "drinks", priceCents: 380, station: "bar", active: true, sortOrder: 1, allergens: ["sulphites"] }),
      menuItem({ id: "d3", name: "Refresco", category: "drinks", priceCents: 280, station: "bar", active: true, sortOrder: 2 }),
      menuItem({
        id: "d4", name: "Café Solo", category: "drinks", priceCents: 160, station: "bar", active: true, sortOrder: 3,
        modifierGroups: [{ id: "g-milk", name: "Leche", min: 0, max: 1, options: [{ id: "o-cortado", name: "Cortado", priceCents: 20 }, { id: "o-avena", name: "Bebida de avena", priceCents: 40 }] }],
      }),
      menuItem({ id: "f1", name: "Patatas Bravas", category: "tapas", priceCents: 750, station: "kitchen", active: true, sortOrder: 0, allergens: ["eggs", "mustard"] }),
      menuItem({ id: "f2", name: "Croquetas (6u)", category: "tapas", priceCents: 900, station: "kitchen", active: true, sortOrder: 1, allergens: ["gluten", "milk", "eggs"] }),
      menuItem({
        id: "f3", name: "Tortilla Española", category: "food", priceCents: 650, station: "kitchen", active: true, sortOrder: 0, allergens: ["eggs"],
        modifierGroups: [{ id: "g-tortilla", name: "Punto", min: 1, max: 1, options: [{ id: "o-jugosa", name: "Jugosa", priceCents: 0 }, { id: "o-cuajada", name: "Cuajada", priceCents: 0 }] }],
      }),
      menuItem({ id: "f4", name: "Pulpo a la Gallega", category: "food", priceCents: 1650, station: "kitchen", active: true, sortOrder: 1, allergens: ["molluscs"] }),
      menuItem({
        id: "f5", name: "Hamburguesa de la casa", category: "food", priceCents: 1290, station: "kitchen", active: true, sortOrder: 2,
        allergens: ["gluten", "milk", "eggs", "sesame", "mustard"],
        modifierGroups: [
          { id: "g-punto", name: "Punto", min: 1, max: 1, options: [{ id: "o-poco", name: "Poco hecha", priceCents: 0 }, { id: "o-punto", name: "Al punto", priceCents: 0 }, { id: "o-hecha", name: "Muy hecha", priceCents: 0 }] },
          { id: "g-extras", name: "Extras", min: 0, max: 3, options: [{ id: "o-queso", name: "Queso", priceCents: 100 }, { id: "o-bacon", name: "Bacon", priceCents: 150 }, { id: "o-huevo", name: "Huevo", priceCents: 120 }] },
        ],
      }),
      menuItem({ id: "f6", name: "Tarta de queso", category: "food", priceCents: 550, station: "kitchen", active: true, sortOrder: 3, allergens: ["milk", "eggs", "gluten"], course: 3 }),
    ],
    tickets: [
      makeTicket({
        id: "tk-m1", tableId: "m1", waiterStaffId: "s1", openedAt: minutesAgo(25, now), lastSentAt: minutesAgo(18, now), guests: 3,
        lines: [
          makeLine({ id: "l1", menuItemId: "d1", name: "Caña Estrella", priceCents: 260, qty: 2, station: "bar", status: "sent", sentAt: minutesAgo(18, now), allergens: ["gluten"] }),
          makeLine({ id: "l2", menuItemId: "f1", name: "Patatas Bravas", priceCents: 750, qty: 1, station: "kitchen", status: "sent", sentAt: minutesAgo(18, now), allergens: ["eggs", "mustard"], course: 1 }),
          // Segundo retenido: no sale en cocina hasta «Marchar segundos».
          makeLine({ id: "l7", menuItemId: "f4", name: "Pulpo a la Gallega", priceCents: 1650, qty: 1, station: "kitchen", status: "sent", sentAt: minutesAgo(18, now), firedAt: null, allergens: ["molluscs"], course: 2 }),
        ],
      }),
      makeTicket({
        id: "tk-m2", tableId: "m2", waiterStaffId: "s1", openedAt: minutesAgo(40, now), lastSentAt: minutesAgo(9, now), guests: 4,
        lines: [
          makeLine({ id: "l3", menuItemId: "d2", name: "Copa Rioja", priceCents: 380, qty: 3, station: "bar", status: "ready", sentAt: minutesAgo(9, now), readyAt: minutesAgo(2, now), allergens: ["sulphites"] }),
          makeLine({ id: "l4", menuItemId: "f2", name: "Croquetas (6u)", priceCents: 900, qty: 1, station: "kitchen", status: "sent", sentAt: minutesAgo(9, now), allergens: ["gluten", "milk", "eggs"], course: 1 }),
        ],
      }),
      makeTicket({
        id: "tk-b1", tableId: "b1", waiterStaffId: "s3", openedAt: minutesAgo(20, now), lastSentAt: minutesAgo(14, now), guests: 2,
        lines: [
          makeLine({ id: "l5", menuItemId: "d4", name: "Café Solo", priceCents: 160, qty: 2, station: "bar", status: "sent", sentAt: minutesAgo(14, now) }),
        ],
      }),
      makeTicket({
        id: "tk-t1", tableId: "t1", waiterStaffId: "s3", openedAt: minutesAgo(10, now), lastSentAt: minutesAgo(5, now), guests: 2,
        lines: [
          makeLine({
            id: "l6", menuItemId: "f3", name: "Tortilla Española", priceCents: 650, qty: 1, station: "kitchen", note: "sin cebolla", status: "sent",
            sentAt: minutesAgo(5, now), allergens: ["eggs"], course: 1,
            modifiers: [{ groupId: "g-tortilla", optionId: "o-jugosa", groupName: "Punto", name: "Jugosa", priceCents: 0 }],
          }),
        ],
      }),
    ],
    shift,
    closedShifts: [],
    closedTickets: pastOrders.tickets,
    payments: pastOrders.payments,
    tipAllocations: [],
    staff: [
      { id: "s1", fullName: "Carlos (Sala)", role: "waiter", weight: 1, active: true },
      { id: "s2", fullName: "Elena (Cocina)", role: "kitchen", weight: 1, active: true },
      { id: "s3", fullName: "Marta (Barra)", role: "waiter", weight: 1, active: true },
      { id: "s4", fullName: "Diego (Gerente)", role: "manager", weight: 1.1, active: true },
    ],
    pins: { s1: "1234", s2: "2345", s3: "3456", s4: "4567" },
    rota,
    reservations: demoReservations(now),
    // En la demo los QR de mesa son fáciles de leer (…/carta?t=mesa-m3); en producción son aleatorios.
    tableMenuLinks: ["m1", "m2", "m3", "m4", "m5", "b1", "t1", "t2", "bt1"].map((id) => ({ tableId: id, token: `mesa-${id}` })),
    guestRequests: [
      {
        id: "gr-demo-1",
        tableId: "m3",
        kind: "order",
        items: [
          { menuItemId: "d1", name: "Caña Estrella", qty: 2, unitPriceCents: 260, modifiers: [], note: null },
          { menuItemId: "f2", name: "Croquetas (6u)", qty: 1, unitPriceCents: 900, modifiers: [], note: "sin prisa" },
        ],
        note: null,
        status: "pending",
        createdAt: minutesAgo(2, now),
        resolvedAt: null,
      },
    ],
    timeEntries: [
      ...history,
      { id: "te1", staffId: "s1", action: "in", at: minutesAgo(390, now), correctionReason: null },
      { id: "te2", staffId: "s2", action: "in", at: minutesAgo(360, now), correctionReason: null },
      { id: "te3", staffId: "s3", action: "in", at: minutesAgo(300, now), correctionReason: null },
      { id: "te4", staffId: "s4", action: "in", at: minutesAgo(420, now), correctionReason: null },
    ],
    devices: [
      { id: "dev_1", label: "Móvil Sala (Carlos)", role: "waiter", linkId: "qr_sala", lastSeenAt: minutesAgo(0, now), batteryPct: 78, charging: false, revokedAt: null },
      { id: "dev_2", label: "Tablet Cocina", role: "kitchen", linkId: "qr_cocina", lastSeenAt: minutesAgo(0, now), batteryPct: 92, charging: true, revokedAt: null },
      { id: "dev_3", label: "Móvil Terraza", role: "waiter", linkId: "qr_sala", lastSeenAt: minutesAgo(2, now), batteryPct: 19, charging: false, revokedAt: null },
    ],
    deviceLinks: [
      { id: "qr_sala", label: "QR Sala", role: "waiter", kind: "printed", token: "TF-SALA-2026", expiresAt: null, revokedAt: null, usedAt: minutesAgo(3 * 24 * 60, now), createdAt: minutesAgo(30 * 24 * 60, now) },
      { id: "qr_cocina", label: "QR Cocina / Barra", role: "kitchen", kind: "printed", token: "TF-COCINA-2026", expiresAt: null, revokedAt: null, usedAt: minutesAgo(30 * 24 * 60, now), createdAt: minutesAgo(30 * 24 * 60, now) },
      { id: "qr_gerente", label: "QR Gerente", role: "manager", kind: "printed", token: "TF-GERENTE-2026", expiresAt: null, revokedAt: null, usedAt: null, createdAt: minutesAgo(30 * 24 * 60, now) },
    ],
    ownerEmail: "diego@barlaesquina.es",
    managerRequests: [],
    outbox: [],
    pinGuard: { failures: 0, lockedUntil: null },
  };
}

/** Códigos de activación válidos en la demo (cada uno sirve una sola vez por sesión). */

/**
 * Local recién dado de alta: zonas base, unas mesas y una carta de ejemplo para editar,
 * el dueño en Equipo con su PIN y los 3 QR impresos. Sin comandas ni cobros.
 */
export function createNewRestaurantState(input: {
  restaurantId: string;
  name: string;
  ownerName: string;
  ownerEmail: string;
  managerPin: string;
  tokens: Record<"waiter" | "kitchen" | "manager", string>;
  now?: number;
}): DemoState {
  const now = input.now ?? Date.now();
  const at = new Date(now).toISOString();
  const el = (e: Omit<FloorElement, "rotationDeg" | "status" | "style"> & Partial<Pick<FloorElement, "rotationDeg">>): FloorElement => ({
    rotationDeg: 0,
    status: "free",
    style: "standard",
    ...e,
  });
  const printed = (id: string, role: "waiter" | "kitchen" | "manager", label: string) => ({
    id, label, role, kind: "printed" as const, token: input.tokens[role], expiresAt: null, revokedAt: null, usedAt: null, createdAt: at,
  });
  return {
    restaurant: { id: input.restaurantId, name: input.name, alertMinutes: 12, hasKitchenDisplay: true, tipSplitMode: "hours", guestOrdering: "confirm" },
    zones: [
      { id: "salon", name: "Salón Interior", sortOrder: 0, backgroundUrl: null, backgroundOpacity: 60 },
      { id: "terraza", name: "Terraza", sortOrder: 1, backgroundUrl: null, backgroundOpacity: 60 },
    ],
    elements: [
      el({ id: "m1", zoneId: "salon", label: "M1", shape: "square", seats: 4, xPct: 10, yPct: 14, wPct: 16, hPct: 18 }),
      el({ id: "m2", zoneId: "salon", label: "M2", shape: "square", seats: 4, xPct: 34, yPct: 14, wPct: 16, hPct: 18 }),
      el({ id: "m3", zoneId: "salon", label: "M3", shape: "rect", seats: 6, xPct: 10, yPct: 48, wPct: 22, hPct: 17 }),
      el({ id: "b1", zoneId: "salon", label: "Barra", shape: "bar", seats: 4, xPct: 62, yPct: 20, wPct: 28, hPct: 11 }),
      el({ id: "t1", zoneId: "terraza", label: "T1", shape: "circle", seats: 4, xPct: 12, yPct: 18, wPct: 16, hPct: 20 }),
      el({ id: "t2", zoneId: "terraza", label: "T2", shape: "circle", seats: 4, xPct: 38, yPct: 18, wPct: 16, hPct: 20 }),
    ],
    groups: [],
    menu: [
      menuItem({ id: "d1", name: "Caña", category: "drinks", priceCents: 250, station: "bar", active: true, sortOrder: 0 }),
      menuItem({ id: "d2", name: "Agua", category: "drinks", priceCents: 180, station: "bar", active: true, sortOrder: 1 }),
      menuItem({ id: "d3", name: "Café", category: "drinks", priceCents: 150, station: "bar", active: true, sortOrder: 2 }),
      menuItem({ id: "f1", name: "Ración de ejemplo", category: "tapas", priceCents: 800, station: "kitchen", active: true, sortOrder: 0 }),
      menuItem({ id: "f2", name: "Plato de ejemplo", category: "food", priceCents: 1200, station: "kitchen", active: true, sortOrder: 0 }),
    ],
    tickets: [],
    closedTickets: [],
    shift: { id: "shift-1", openedAt: at, closedAt: null, tipSplitMode: null },
    closedShifts: [],
    payments: [],
    tipAllocations: [],
    staff: [{ id: "owner", fullName: `${input.ownerName.trim()} (Dueño)`, role: "owner", weight: 1, active: true }],
    pins: { owner: input.managerPin },
    timeEntries: [],
    rota: [],
    reservations: [],
    tableMenuLinks: [],
    guestRequests: [],
    devices: [],
    deviceLinks: [
      printed("qr_sala", "waiter", "QR Sala"),
      printed("qr_cocina", "kitchen", "QR Cocina / Barra"),
      printed("qr_gerente", "manager", "QR Gerente"),
    ],
    ownerEmail: input.ownerEmail.trim().toLowerCase(),
    managerRequests: [],
    outbox: [],
    pinGuard: { failures: 0, lockedUntil: null },
  };
}
