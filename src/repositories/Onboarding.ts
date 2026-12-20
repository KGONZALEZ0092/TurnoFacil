import type { Id } from "../domain/types";
import type { OnboardingInput } from "../domain/onboarding";

export interface ActivationResult {
  restaurantId: Id;
  /** Ficha del dueño en Equipo (con el PIN inicial de gerente). */
  ownerStaffId: Id;
}

/**
 * Alta de un local nuevo. Va aparte de `Repository` porque el local aún no existe.
 * Crea el local (`restaurant_id`), zonas base, turno, la ficha del dueño con su PIN
 * y los 3 QR impresos (sala, cocina/barra, gerente). Gasta el código de activación.
 */
export interface OnboardingService {
  readonly kind: "demo" | "supabase";
  activateRestaurant(input: OnboardingInput): Promise<ActivationResult>;
}
