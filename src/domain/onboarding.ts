/**
 * Alta de un local nuevo con código de activación (una sola vez por local).
 * Lógica pura: la usan la demo y Supabase.
 */

export interface OnboardingInput {
  /** Código de un solo uso entregado al contratar (ligado al pago/suscripción). */
  activationCode: string;
  restaurantName: string;
  ownerName: string;
  /** Obligatorio: recupera el acceso y recibe los códigos del QR de gerente. */
  ownerEmail: string;
  /** PIN inicial del dueño/gerente (4 dígitos). */
  managerPin: string;
}

export const ONBOARDING_LIMITS = { nameMin: 2, nameMax: 60 } as const;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const CODE_RE = /^TF-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

/** «tf alta 0001» → «TF-ALTA-0001». Tolera minúsculas, espacios y guiones al dictarlo. */
export function normalizeActivationCode(code: string): string {
  const raw = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = raw.startsWith("TF") ? raw.slice(2) : raw;
  return body.length === 8 ? `TF-${body.slice(0, 4)}-${body.slice(4)}` : code.trim().toUpperCase();
}

/** PIN fácil de adivinar: repetido (1111) o consecutivo (1234, 4321). */
export function isWeakPin(pin: string): boolean {
  if (!/^\d{4}$/.test(pin)) return false;
  const d = [...pin].map(Number);
  const steps = d.slice(1).map((n, i) => n - d[i]);
  return steps.every((s) => s === 0) || steps.every((s) => s === 1) || steps.every((s) => s === -1);
}

export type OnboardingField = keyof OnboardingInput;

/** Devuelve los errores por campo (vacío si todo es válido). */
export function validateOnboardingInput(input: OnboardingInput): Partial<Record<OnboardingField, string>> {
  const errors: Partial<Record<OnboardingField, string>> = {};
  if (!CODE_RE.test(normalizeActivationCode(input.activationCode))) {
    errors.activationCode = "El código tiene este formato: TF-XXXX-XXXX";
  }
  const name = input.restaurantName.trim();
  if (name.length < ONBOARDING_LIMITS.nameMin || name.length > ONBOARDING_LIMITS.nameMax) {
    errors.restaurantName = `Entre ${ONBOARDING_LIMITS.nameMin} y ${ONBOARDING_LIMITS.nameMax} caracteres`;
  }
  const owner = input.ownerName.trim();
  if (owner.length < ONBOARDING_LIMITS.nameMin || owner.length > ONBOARDING_LIMITS.nameMax) {
    errors.ownerName = "Escribe tu nombre";
  }
  if (!EMAIL_RE.test(input.ownerEmail.trim())) errors.ownerEmail = "Email no válido";
  if (!/^\d{4}$/.test(input.managerPin)) errors.managerPin = "El PIN tiene 4 dígitos";
  else if (isWeakPin(input.managerPin)) errors.managerPin = "PIN demasiado fácil (evita 1111 o 1234)";
  return errors;
}
