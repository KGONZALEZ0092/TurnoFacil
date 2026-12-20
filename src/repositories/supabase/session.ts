import type { SupabaseClient } from "@supabase/supabase-js";
import type { BoundDevice, Id, ManagerBindRequest, RedeemResult, StaffRole } from "../../domain/types";
import { RepositoryError } from "../Repository";
import { toBoundDevice, toManagerBindRequest, type BoundDeviceRow, type ManagerBindRequestRow } from "./mappers";

/**
 * Sesión y acceso con Supabase Auth.
 *
 * - Gerente: cuenta con email (enlace mágico o contraseña).
 * - Móvil/tablet de sala o cocina: sesión anónima que se vincula a un local
 *   canjeando el token del QR (`/vincular?token=...`). Requiere activar
 *   "Anonymous sign-ins" en Supabase → Authentication → Providers.
 */

export interface RestaurantAccess {
  restaurantId: Id;
  role: StaffRole;
}

export async function signInManagerWithEmail(db: SupabaseClient, email: string, redirectTo?: string): Promise<void> {
  const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
  if (error) throw new RepositoryError("invalid", error.message);
}

export async function signInManagerWithPassword(db: SupabaseClient, email: string, password: string): Promise<void> {
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw new RepositoryError("forbidden", error.message);
}

/**
 * Vincula este dispositivo a un local con el token del QR. Crea la sesión anónima si no la hay.
 * Con el QR de gerente devuelve una solicitud pendiente (código al email del dueño o aprobación).
 */
export async function bindDeviceWithToken(db: SupabaseClient, token: string, label?: string): Promise<RedeemResult & { restaurantId: Id | null }> {
  const { data: session } = await db.auth.getSession();
  if (!session.session) {
    const { error } = await db.auth.signInAnonymously();
    if (error) throw new RepositoryError("network", error.message);
  }
  const { data, error } = await db.rpc("redeem_device_link", { p_token: token, p_label: label ?? null });
  if (error) throw new RepositoryError(error.code === "42501" ? "forbidden" : error.code === "23505" ? "conflict" : "invalid", error.message);
  const res = data as
    | { status: "bound"; device: BoundDeviceRow & { restaurant_id: string } }
    | { status: "pending_approval"; request: ManagerBindRequestRow };
  if (res.status === "bound") return { status: "bound", device: toBoundDevice(res.device), restaurantId: res.device.restaurant_id };
  return { status: "pending_approval", request: toManagerBindRequest(res.request), restaurantId: null };
}

/** Locales a los que tiene acceso la sesión actual (gerente o dispositivo vinculado). */
export async function listMyRestaurants(db: SupabaseClient): Promise<RestaurantAccess[]> {
  const { data, error } = await db.rpc("tf_my_restaurants");
  if (error) throw new RepositoryError("network", error.message);
  const rows = (data ?? []) as { restaurant_id: string; role: StaffRole }[];
  return rows.map((r) => ({ restaurantId: r.restaurant_id, role: r.role }));
}

/** Latido periódico del dispositivo (última conexión y batería en el panel del gerente). */
export async function sendDeviceHeartbeat(db: SupabaseClient, battery?: { pct: number; charging: boolean }): Promise<void> {
  await db.rpc("device_heartbeat", {
    p_battery_level: battery ? Math.round(battery.pct) : null,
    p_charging: battery?.charging ?? null,
  });
}

export async function signOut(db: SupabaseClient): Promise<void> {
  await db.auth.signOut();
}

/** QR de gerente: confirma la solicitud con el código enviado al email del dueño. */
export async function confirmManagerBinding(db: SupabaseClient, requestId: Id, code: string): Promise<BoundDevice> {
  const { data, error } = await db.rpc("confirm_manager_binding", { p_request_id: requestId, p_code: code.trim() });
  if (error) throw new RepositoryError(error.code === "42501" ? "forbidden" : "invalid", error.message);
  const res = data as { ok: true; device: BoundDeviceRow } | { ok: false; attempts_left: number };
  if (res.ok) return toBoundDevice(res.device);
  if (res.attempts_left <= 0) throw new RepositoryError("forbidden", "Demasiados intentos. Vuelve a escanear el QR de gerente.");
  const left = res.attempts_left;
  throw new RepositoryError("invalid", `Código incorrecto. Te quedan ${left} ${left === 1 ? "intento" : "intentos"}.`);
}

/** Estado de una solicitud de gerente (por si otro gerente la aprueba mientras se espera). */
export async function getManagerBindRequest(db: SupabaseClient, requestId: Id): Promise<{ request: ManagerBindRequest; device: BoundDevice | null }> {
  const { data, error } = await db.rpc("get_manager_bind_request", { p_request_id: requestId });
  if (error) throw new RepositoryError(error.code === "42501" ? "forbidden" : "not_found", error.message);
  const res = data as { request: ManagerBindRequestRow; device: BoundDeviceRow | null };
  return { request: toManagerBindRequest(res.request), device: res.device ? toBoundDevice(res.device) : null };
}

/** Quién hay en la sesión: nadie, un dispositivo (anónimo) o una persona con email. */
export async function currentAuth(db: SupabaseClient): Promise<{ kind: "none" } | { kind: "device" } | { kind: "email"; email: string }> {
  const { data } = await db.auth.getSession();
  const user = data.session?.user;
  if (!user) return { kind: "none" };
  if (user.is_anonymous || !user.email) return { kind: "device" };
  return { kind: "email", email: user.email };
}
