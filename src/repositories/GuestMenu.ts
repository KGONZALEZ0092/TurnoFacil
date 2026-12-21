import type { GuestCartItem, GuestMenu, GuestRequestStatus } from "../domain/guest";
import type { Id } from "../domain/types";

export interface GuestOrderResult {
  requestId: Id;
  /** `accepted` = ya va a barra/cocina; `pending` = lo tiene que confirmar el camarero. */
  status: Extract<GuestRequestStatus, "pending" | "accepted">;
}

/**
 * Lo que hace el cliente desde el QR de su mesa, sin cuenta ni sesión. Va aparte de `Repository`
 * porque no hay local "conectado": todo se identifica por el token del QR de la mesa, y el servidor
 * valida carta, precios, modo del local y límites (en Supabase, RPC abiertas a `anon`).
 */
export interface GuestMenuService {
  loadGuestMenu(token: string): Promise<GuestMenu>;
  /** `clientOpId` evita duplicar el pedido si el cliente pulsa dos veces o se reintenta. */
  submitGuestOrder(token: string, input: { items: GuestCartItem[]; note: string | null; clientOpId: string }): Promise<GuestOrderResult>;
  /** Llamar al camarero o pedir la cuenta. No se duplica si ya hay un aviso igual sin atender. */
  callStaff(token: string, kind: "waiter" | "bill"): Promise<void>;
  /** Estado de las peticiones hechas desde este móvil (para «Confirmado» / «Rechazado»). */
  guestRequestStatus(token: string, ids: Id[]): Promise<{ id: Id; status: GuestRequestStatus }[]>;
}
