import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_GUEST_MODE, isGuestMode, type GuestCartItem, type GuestMenu, type GuestRequestStatus } from "../../domain/guest";
import type { Id, MenuItem } from "../../domain/types";
import type { GuestMenuService, GuestOrderResult } from "../GuestMenu";
import { RepositoryError } from "../Repository";
import { toRepoError } from "./SupabaseRepository";

/**
 * Carta QR del cliente contra Supabase: RPC abiertas a `anon` (no hace falta iniciar sesión) que
 * solo aceptan el token del QR de la mesa. Precios, modo del local y límites los pone el servidor.
 */
export class SupabaseGuestMenu implements GuestMenuService {
  constructor(private readonly db: SupabaseClient) {}

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    let res: { data: unknown; error: PostgrestError | null };
    try {
      res = await this.db.rpc(fn, args);
    } catch (err) {
      throw toRepoError(err as Error);
    }
    if (res.error) throw toRepoError(res.error);
    return res.data as T;
  }

  async loadGuestMenu(token: string): Promise<GuestMenu> {
    const m = await this.call<{ restaurantName: string; tableLabel: string; mode: string; items: MenuItem[] }>("guest_menu", { p_token: token });
    return { restaurantName: m.restaurantName, tableLabel: m.tableLabel, mode: isGuestMode(m.mode) ? m.mode : DEFAULT_GUEST_MODE, items: m.items ?? [] };
  }

  async submitGuestOrder(token: string, input: { items: GuestCartItem[]; note: string | null; clientOpId: string }): Promise<GuestOrderResult> {
    const r = await this.call<{ requestId: Id; status: string }>("guest_submit_order", {
      p_token: token,
      p_items: input.items.map((i) => ({ menuItemId: i.menuItemId, qty: i.qty, modifiers: i.modifiers, note: i.note })),
      p_note: input.note,
      p_client_op_id: input.clientOpId,
    });
    if (!r?.requestId) throw new RepositoryError("invalid", "No se pudo enviar el pedido");
    return { requestId: r.requestId, status: r.status === "accepted" ? "accepted" : "pending" };
  }

  async callStaff(token: string, kind: "waiter" | "bill"): Promise<void> {
    await this.call("guest_call", { p_token: token, p_kind: kind });
  }

  async guestRequestStatus(token: string, ids: Id[]): Promise<{ id: Id; status: GuestRequestStatus }[]> {
    if (ids.length === 0) return [];
    return (await this.call<{ id: Id; status: GuestRequestStatus }[]>("guest_request_status", { p_token: token, p_ids: ids })) ?? [];
  }
}
