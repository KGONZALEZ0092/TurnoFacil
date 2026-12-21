import { resolveModifiers, type ModifierPick } from "./menu";
import type { Cents, Id, IsoDateTime, LineModifier, MenuItem } from "./types";

/**
 * Carta QR en la mesa: el cliente ve la carta y (según el ajuste del local) pide desde su móvil.
 *
 * - `off`: el QR no muestra nada.
 * - `menu`: solo ver la carta (y llamar al camarero / pedir la cuenta).
 * - `confirm`: el cliente pide y un camarero acepta el pedido antes de que llegue a barra/cocina.
 * - `direct`: va directo a barra/cocina **si la mesa ya está abierta** por un camarero; si no, pide confirmación
 *   (así una foto del QR no sirve para mandar pedidos de broma a una mesa vacía).
 */
export type GuestOrderingMode = "off" | "menu" | "confirm" | "direct";

export const GUEST_MODES: readonly { id: GuestOrderingMode; label: string; hint: string }[] = [
  { id: "off", label: "Desactivada", hint: "El QR de la mesa no muestra nada." },
  { id: "menu", label: "Solo ver la carta", hint: "Ven precios y alérgenos, y pueden llamar al camarero o pedir la cuenta." },
  { id: "confirm", label: "Pedir con confirmación", hint: "El pedido llega al camarero, que lo acepta antes de enviarlo a barra/cocina." },
  { id: "direct", label: "Pedir directo a cocina", hint: "Si la mesa ya está abierta por un camarero, va directo; si no, pide confirmación." },
];

export const DEFAULT_GUEST_MODE: GuestOrderingMode = "confirm";
export const isGuestMode = (v: unknown): v is GuestOrderingMode => v === "off" || v === "menu" || v === "confirm" || v === "direct";

/** Límites contra pedidos de broma o por error. */
export const GUEST_MAX_LINE_QTY = 10;
export const GUEST_MAX_UNITS = 30;
export const GUEST_MAX_LINES = 20;
export const GUEST_NOTE_MAX = 140;
/** Pedidos sin confirmar a la vez por mesa. */
export const GUEST_MAX_PENDING_ORDERS = 3;
/** Peticiones (pedidos y avisos) por mesa en `GUEST_RATE_WINDOW_MIN` minutos. */
export const GUEST_RATE_LIMIT = 8;
export const GUEST_RATE_WINDOW_MIN = 10;

export interface GuestCartItem {
  menuItemId: Id;
  qty: number;
  modifiers: ModifierPick[];
  note: string | null;
}

export interface GuestRequestItem {
  menuItemId: Id;
  name: string;
  qty: number;
  unitPriceCents: Cents;
  modifiers: LineModifier[];
  note: string | null;
}

export type GuestRequestKind = "order" | "waiter" | "bill";
export type GuestRequestStatus = "pending" | "accepted" | "rejected" | "done";

export interface GuestRequest {
  id: Id;
  tableId: Id;
  kind: GuestRequestKind;
  items: GuestRequestItem[];
  note: string | null;
  status: GuestRequestStatus;
  createdAt: IsoDateTime;
  resolvedAt: IsoDateTime | null;
}

export const GUEST_REQUEST_LABEL: Record<GuestRequestKind, string> = {
  order: "Pedido",
  waiter: "Llama al camarero",
  bill: "Pide la cuenta",
};

/** Lo que ve el cliente al escanear el QR de su mesa. Sin datos internos (ni equipo, ni caja). */
export interface GuestMenu {
  restaurantName: string;
  tableLabel: string;
  mode: GuestOrderingMode;
  /** Solo productos disponibles. */
  items: MenuItem[];
}

/** QR de la carta de una mesa (solo gerente). */
export interface TableMenuLink {
  tableId: Id;
  token: string;
  url: string;
}

export type CartCheck = { ok: true; items: GuestRequestItem[]; totalCents: Cents } | { ok: false; error: string };

/** Valida el carrito del cliente contra la carta: productos disponibles, opciones, cantidades y nota. */
export function validateGuestCart(cart: readonly GuestCartItem[], menu: readonly MenuItem[], note: string | null = null): CartCheck {
  if (cart.length === 0) return { ok: false, error: "El pedido está vacío" };
  if (cart.length > GUEST_MAX_LINES) return { ok: false, error: `Como mucho ${GUEST_MAX_LINES} productos distintos por pedido` };
  if ((note ?? "").length > GUEST_NOTE_MAX) return { ok: false, error: `La nota es demasiado larga (máx. ${GUEST_NOTE_MAX})` };
  const items: GuestRequestItem[] = [];
  let units = 0;
  for (const c of cart) {
    if (!Number.isInteger(c.qty) || c.qty < 1 || c.qty > GUEST_MAX_LINE_QTY) {
      return { ok: false, error: `Cantidad no válida (máx. ${GUEST_MAX_LINE_QTY} de cada)` };
    }
    const item = menu.find((m) => m.id === c.menuItemId && m.active);
    if (!item) return { ok: false, error: "Algún producto ya no está disponible" };
    const lineNote = c.note?.trim() || null;
    if ((lineNote ?? "").length > GUEST_NOTE_MAX) return { ok: false, error: "Nota demasiado larga" };
    const r = resolveModifiers(item, c.modifiers);
    if (!r.ok) return { ok: false, error: r.error };
    units += c.qty;
    items.push({ menuItemId: item.id, name: item.name, qty: c.qty, unitPriceCents: r.unitPriceCents, modifiers: r.modifiers, note: lineNote });
  }
  if (units > GUEST_MAX_UNITS) return { ok: false, error: `Como mucho ${GUEST_MAX_UNITS} unidades por pedido: pide el resto al camarero` };
  return { ok: true, items, totalCents: items.reduce((a, i) => a + i.unitPriceCents * i.qty, 0) };
}

/** Añade al carrito (suma si ya hay uno igual: mismo producto, opciones y nota). */
export function addToCart(cart: readonly GuestCartItem[], add: GuestCartItem): GuestCartItem[] {
  const key = (picks: readonly ModifierPick[]) => picks.map((m) => `${m.groupId}:${m.optionId}`).sort().join("|");
  const same = (c: GuestCartItem) => c.menuItemId === add.menuItemId && (c.note ?? null) === (add.note ?? null) && key(c.modifiers) === key(add.modifiers);
  const i = cart.findIndex(same);
  if (i === -1) return [...cart, add];
  return cart.map((c, j) => (j === i ? { ...c, qty: Math.min(GUEST_MAX_LINE_QTY, c.qty + add.qty) } : c));
}

export const guestRequestTotal = (r: Pick<GuestRequest, "items">): Cents => r.items.reduce((a, i) => a + i.unitPriceCents * i.qty, 0);

/** ¿Puede la mesa pedir otra vez? (límite por ventana de tiempo y pedidos sin confirmar). */
export function guestRateCheck(
  recent: readonly Pick<GuestRequest, "kind" | "status" | "createdAt">[],
  kind: GuestRequestKind,
  now: number = Date.now(),
): { ok: true } | { ok: false; error: string } {
  const windowStart = now - GUEST_RATE_WINDOW_MIN * 60_000;
  if (recent.filter((r) => Date.parse(r.createdAt) >= windowStart).length >= GUEST_RATE_LIMIT) {
    return { ok: false, error: "Demasiadas peticiones seguidas desde esta mesa. Avisa al camarero." };
  }
  if (kind === "order" && recent.filter((r) => r.kind === "order" && r.status === "pending").length >= GUEST_MAX_PENDING_ORDERS) {
    return { ok: false, error: "Hay pedidos sin confirmar en esta mesa: espera a que el camarero los vea." };
  }
  return { ok: true };
}

/** Token del QR de mesa: aleatorio, largo y sin caracteres ambiguos. */
export function newGuestToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
}
