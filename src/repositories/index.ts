import { getSupabase, isSupabaseConfigured } from "../lib/supabaseClient";
import type { Id } from "../domain/types";
import { DemoMemoryRepository, type DemoRepositoryOptions } from "./demo/DemoMemoryRepository";
import { SupabaseRepository } from "./supabase/SupabaseRepository";
import type { Repository } from "./Repository";
import type { OnboardingService } from "./Onboarding";
import { SupabaseOnboarding } from "./supabase/onboarding";
import { SupabaseGuestMenu } from "./supabase/SupabaseGuestMenu";
import type { GuestMenuService } from "./GuestMenu";

export * from "./Repository";
export * from "./Onboarding";
export * from "./GuestMenu";
export { DemoMemoryRepository } from "./demo/DemoMemoryRepository";
export { SupabaseRepository } from "./supabase/SupabaseRepository";
export { DEMO_RESTAURANT_ID } from "./demo/seed";
export { isSupabaseConfigured };

/** Demo guiada "Bar La Esquina": en memoria, sin red y sin tocar datos reales. */
export function createDemoRepository(options?: DemoRepositoryOptions): DemoMemoryRepository {
  return new DemoMemoryRepository(options);
}

/** Repositorio de producción para un local concreto (la sesión de Supabase Auth debe tener acceso a él). */
export function createSupabaseRepository(restaurantId: Id): Repository {
  return new SupabaseRepository(getSupabase(), restaurantId);
}

/** Alta de un local nuevo con código de activación (el dueño debe haber entrado con su email). */
export function createSupabaseOnboarding(): OnboardingService {
  return new SupabaseOnboarding(getSupabase());
}

/** Carta QR del cliente (sin sesión: RPC abiertas a anon con el token de la mesa). */
export function createSupabaseGuestMenu(): GuestMenuService {
  return new SupabaseGuestMenu(getSupabase());
}
