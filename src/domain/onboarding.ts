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
/**
 * Códigos de activación: los genera el sistema con un contador al contratar
 * (TF-ALTA-0001, TF-ALTA-0002…), nunca se escriben a mano. Como un contador se adivina,
 * cada código queda ligado al email de quien contrata: solo sirve con ese email.
 */
export const ACTIVATION_CODE_PREFIX = "TF-ALTA";
const CODE_RE = /^TF-ALTA-\d{4,}$/;

/** Número de contador → código («7» → «TF-ALTA-0007»). */
export function formatActivationCode(n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error("El contador de códigos empieza en 1");
  return `${ACTIVATION_CODE_PREFIX}-${String(n).padStart(4, "0")}`;
}

/** «tf alta 1» o «alta-0001» → «TF-ALTA-0001». Tolera minúsculas, espacios, guiones y ceros de menos. */
export function normalizeActivationCode(code: string): string {
  const raw = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = /^(?:TF)?ALTA(\d{1,8})$/.exec(raw);
  return m && Number(m[1]) > 0 ? formatActivationCode(Number(m[1])) : code.trim().toUpperCase();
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
    errors.activationCode = "El código tiene este formato: TF-ALTA-0001";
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
