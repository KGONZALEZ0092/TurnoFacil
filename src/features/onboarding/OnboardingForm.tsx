import { useEffect, useState } from "react";
import { KeyRound, Store } from "lucide-react";
import { validateOnboardingInput, type OnboardingField, type OnboardingInput } from "../../domain/onboarding";
import type { ActivationResult } from "../../repositories/Onboarding";
import { repoErrorMessage, useOnboarding } from "../../repositories/react";

const input =
  "mt-1 w-full min-h-[48px] rounded-xl border bg-white px-3 text-sm font-bold dark:bg-slate-800 border-slate-300 dark:border-slate-700";
const errText = "mt-1 text-xs font-bold text-rose-700 dark:text-rose-300";

/** Alta de un local nuevo con el código de activación (una sola vez por local). */
export function OnboardingForm({
  onDone,
  onCancel,
  defaultEmail = "",
}: {
  onDone: (result: ActivationResult, input: OnboardingInput) => void;
  onCancel: () => void;
  /** En producción, el email con el que el dueño ya ha entrado. */
  defaultEmail?: string;
}) {
  const onboarding = useOnboarding();
  const [form, setForm] = useState<OnboardingInput>({ activationCode: "", restaurantName: "", ownerName: "", ownerEmail: defaultEmail, managerPin: "" });
  const [pinRepeat, setPinRepeat] = useState("");
  const [errors, setErrors] = useState<Partial<Record<OnboardingField | "pinRepeat", string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const demoCode =
    onboarding && "demoActivationCode" in onboarding && typeof onboarding.demoActivationCode === "function"
      ? (onboarding.demoActivationCode as () => string | null)()
      : null;
  // En la demo el código ya viene puesto: es el que «llegaría por email» al contratar.
  useEffect(() => {
    if (demoCode) setForm((f) => (f.activationCode ? f : { ...f, activationCode: demoCode }));
  }, [demoCode]);

  const set = (field: OnboardingField, value: string) => setForm((f) => ({ ...f, [field]: value }));

  const submit = async () => {
    if (!onboarding) return;
    const found: Partial<Record<OnboardingField | "pinRepeat", string>> = validateOnboardingInput(form);
    if (!found.managerPin && pinRepeat !== form.managerPin) found.pinRepeat = "Los PIN no coinciden";
    setErrors(found);
    setServerError(null);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const result = await onboarding.activateRestaurant(form);
      onDone(result, form);
    } catch (err) {
      setServerError(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const field = (name: OnboardingField, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-xs font-bold">
      {label}
      <input
        {...props}
        value={form[name]}
        onChange={(e) => set(name, name === "managerPin" ? e.target.value.replace(/\D/g, "").slice(0, 4) : e.target.value)}
        aria-invalid={Boolean(errors[name])}
        className={`${input} ${errors[name] ? "border-rose-400" : ""} ${props.className ?? ""}`}
      />
      {errors[name] && <span className={errText}>{errors[name]}</span>}
    </label>
  );

  return (
    <form
      aria-label="Dar de alta mi local"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl dark:bg-slate-900"
    >
      <div className="flex flex-col items-center text-center">
        <Store className="h-10 w-10 text-emerald-600" />
        <h1 className="mt-2 text-xl font-extrabold">Dar de alta mi local</h1>
        <p className="text-sm text-slate-500">Una sola vez. Después cada dispositivo entra con su QR.</p>
      </div>

      {!onboarding ? (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900">
          Las altas no están disponibles en esta instalación.
        </p>
      ) : (
        <>
          {field("activationCode", "Código de activación", {
            placeholder: "TF-ALTA-0001",
            autoCapitalize: "characters",
            autoComplete: "off",
            className: "font-mono uppercase",
          })}
          {demoCode ? (
            <p className="-mt-2 text-xs text-indigo-700 dark:text-indigo-300">
              Demo: el código ya está puesto (<strong className="font-mono">{demoCode}</strong>). Se generan solos al contratar, uno por local y de un
              solo uso.
            </p>
          ) : (
            <p className="-mt-2 text-xs text-slate-500">Te lo enviamos por email al contratar. Solo vale con ese mismo email.</p>
          )}
          {field("restaurantName", "Nombre del local", { placeholder: "Chiringuito Las Olas", autoComplete: "organization" })}
          {field("ownerName", "Tu nombre", { placeholder: "Lucía", autoComplete: "name" })}
          {field("ownerEmail", "Tu email", { type: "email", placeholder: "tu@email.com", autoComplete: "email" })}
          <p className="-mt-2 text-xs text-slate-500">
            Obligatorio: sirve para recuperar el acceso y recibirás aquí los códigos cuando alguien use el QR de gerente.
          </p>
          <div className="grid grid-cols-2 gap-3">
            {field("managerPin", "Tu PIN de gerente", { type: "password", inputMode: "numeric", placeholder: "••••", className: "text-center tracking-[0.4em]" })}
            <label className="block text-xs font-bold">
              Repite el PIN
              <input
                type="password"
                inputMode="numeric"
                placeholder="••••"
                value={pinRepeat}
                onChange={(e) => setPinRepeat(e.target.value.replace(/\D/g, "").slice(0, 4))}
                aria-invalid={Boolean(errors.pinRepeat)}
                className={`${input} text-center tracking-[0.4em] ${errors.pinRepeat ? "border-rose-400" : ""}`}
              />
              {errors.pinRepeat && <span className={errText}>{errors.pinRepeat}</span>}
            </label>
          </div>
          {serverError && (
            <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
              {serverError}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" /> Activar mi local
          </button>
        </>
      )}
      <button type="button" onClick={onCancel} className="min-h-[44px] w-full rounded-xl border border-slate-300 text-xs font-bold dark:border-slate-700">
        Volver
      </button>
      <p className="text-center text-[11px] text-slate-500">
        TurnoFácil organiza sala, cocina, caja de turno y equipo. No es software de facturación: tus facturas legales siguen como hasta ahora.
      </p>
    </form>
  );
}
