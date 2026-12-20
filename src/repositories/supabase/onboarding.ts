import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeActivationCode, validateOnboardingInput, type OnboardingInput } from "../../domain/onboarding";
import { RepositoryError } from "../Repository";
import type { ActivationResult, OnboardingService } from "../Onboarding";

/**
 * Alta en Supabase. El dueño debe haber iniciado sesión con su email (enlace mágico):
 * así el email queda verificado y es el que recibe los códigos del QR de gerente.
 * La RPC `activate_restaurant` gasta el código y lo crea todo en una transacción.
 */
export class SupabaseOnboarding implements OnboardingService {
  readonly kind = "supabase" as const;

  constructor(private readonly db: SupabaseClient) {}

  async activateRestaurant(input: OnboardingInput): Promise<ActivationResult> {
    const errors = validateOnboardingInput(input);
    const first = Object.values(errors)[0];
    if (first) throw new RepositoryError("invalid", first);

    const { data: auth } = await this.db.auth.getUser();
    const email = auth.user?.email?.toLowerCase();
    if (!auth.user || auth.user.is_anonymous || !email) {
      throw new RepositoryError("forbidden", "Primero entra con tu email: te enviamos un enlace para confirmarlo.");
    }
    if (email !== input.ownerEmail.trim().toLowerCase()) {
      throw new RepositoryError("invalid", `Has entrado como ${email}. Usa ese email o entra con el otro.`);
    }

    const { data, error } = await this.db.rpc("activate_restaurant", {
      p_code: normalizeActivationCode(input.activationCode),
      p_name: input.restaurantName.trim(),
      p_owner_name: input.ownerName.trim(),
      p_manager_pin: input.managerPin,
    });
    if (error) {
      const code = error.code === "42501" ? "forbidden" : error.code === "23505" ? "conflict" : "invalid";
      throw new RepositoryError(code, error.message);
    }
    const res = data as { ok: true; restaurant_id: string; owner_staff_id: string } | { ok: false; error: string };
    if (!res.ok) throw new RepositoryError("forbidden", res.error);
    const data_ = res;
    return { restaurantId: data_.restaurant_id, ownerStaffId: data_.owner_staff_id };
  }
}
