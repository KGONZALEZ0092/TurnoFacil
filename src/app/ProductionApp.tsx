import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { InstallAppButton } from "../features/pwa/InstallAppButton";
import { KeyRound, Loader2, LogOut, Mail, QrCode, Store } from "lucide-react";
import App from "../App.jsx";
import type { DeviceRole, Id, ManagerBindRequest } from "../domain/types";
import { OnboardingForm } from "../features/onboarding/OnboardingForm";
import { WelcomeGuide } from "../features/onboarding/WelcomeGuide";
import { getSupabase } from "../lib/supabaseClient";
import { createSupabaseOnboarding, createSupabaseRepository } from "../repositories";
import { browserStorage, withOfflineQueue } from "../repositories/offline/OfflineRepository";
import { OnboardingProvider, RepositoryProvider, repoErrorMessage } from "../repositories/react";
import {
  bindDeviceWithToken,
  confirmManagerBinding,
  currentAuth,
  getManagerBindRequest,
  listMyRestaurants,
  signInManagerWithEmail,
  signOut,
  type RestaurantAccess,
} from "../repositories/supabase/session";

/** Dispositivo vinculado en este navegador (solo datos de pantalla: el acceso real es la sesión de Supabase). */
export interface DeviceInfo {
  deviceId: Id;
  role: DeviceRole;
  label: string;
}
const DEVICE_KEY = "tf.device";
const loadDevice = (): DeviceInfo | null => {
  try {
    return JSON.parse(localStorage.getItem(DEVICE_KEY) ?? "null") as DeviceInfo | null;
  } catch {
    return null;
  }
};
const saveDevice = (d: DeviceInfo | null) => (d ? localStorage.setItem(DEVICE_KEY, JSON.stringify(d)) : localStorage.removeItem(DEVICE_KEY));

const appBase = () => window.location.origin + import.meta.env.BASE_URL.replace(/\/+$/, "");
const bindTokenFromUrl = (): string | null => {
  const url = new URL(window.location.href);
  const path = url.pathname.slice(import.meta.env.BASE_URL.replace(/\/+$/, "").length) || "/";
  return path === "/vincular" ? url.searchParams.get("token") : null;
};
const clearUrl = () => window.history.replaceState(null, "", import.meta.env.BASE_URL);

type Screen =
  | { kind: "loading" }
  | { kind: "login"; sentTo?: string; note?: string }
  | { kind: "bind"; token: string }
  | { kind: "manager_pending"; request: ManagerBindRequest }
  | { kind: "onboarding"; email: string }
  | { kind: "welcome"; restaurantId: Id; restaurantName: string; ownerName: string }
  | { kind: "pick"; options: RestaurantAccess[] }
  | { kind: "app"; restaurantId: Id; owner: boolean };

const input = "min-h-14 w-full rounded-2xl border border-slate-300 bg-white px-4 text-base font-bold dark:border-slate-700 dark:bg-slate-800";
const primary = "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 text-base font-extrabold text-white disabled:opacity-50";
const secondary = "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 px-5 text-sm font-bold dark:border-slate-700";

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 text-slate-900 dark:bg-slate-950 dark:text-white">
      <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl dark:bg-slate-900">
        <p className="text-center text-2xl font-black">TurnoFácil</p>
        {children}
      </div>
    </div>
  );
}

/**
 * Arranque en producción (Supabase): decide qué local abrir antes de montar la app.
 * - Dueño / gerente: entra con su email (enlace mágico). Sin local → alta con código de activación.
 * - Móvil o tablet del equipo: escanea el QR del local (`/vincular?token=…`); queda una sesión anónima vinculada.
 * - QR de gerente: crea una solicitud que se confirma con el código del email del dueño o la aprueba otro gerente.
 */
export function ProductionApp() {
  const db = getSupabase();
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [device, setDevice] = useState<DeviceInfo | null>(loadDevice);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const resolve = useCallback(async () => {
    setError(null);
    const token = bindTokenFromUrl();
    const auth = await currentAuth(db);
    if (token) return setScreen({ kind: "bind", token });
    if (auth.kind === "none") return setScreen({ kind: "login" });
    const access = await listMyRestaurants(db);
    if (access.length === 0) {
      if (auth.kind === "email") return setScreen({ kind: "onboarding", email: auth.email });
      // Dispositivo desconectado por el gerente (o QR renovado): hay que volver a escanear.
      saveDevice(null);
      setDevice(null);
      await signOut(db);
      return setScreen({ kind: "login", note: "Este dispositivo ya no está vinculado. Escanea el QR del local." });
    }
    if (access.length > 1 && auth.kind === "email") return setScreen({ kind: "pick", options: access });
    setScreen({ kind: "app", restaurantId: access[0].restaurantId, owner: auth.kind === "email" });
  }, [db]);

  useEffect(() => {
    resolve().catch((err) => {
      setError(repoErrorMessage(err));
      setScreen({ kind: "login" });
    });
    // Al volver del enlace mágico, Supabase abre la sesión: se vuelve a decidir.
    const { data } = db.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN") void resolve().catch(() => undefined);
    });
    return () => data.subscription.unsubscribe();
  }, [db, resolve]);

  // Solicitud de gerente pendiente: si otro gerente la aprueba, se avanza sola.
  const pendingId = screen.kind === "manager_pending" ? screen.request.id : null;
  useEffect(() => {
    if (!pendingId) return;
    const t = setInterval(async () => {
      const r = await getManagerBindRequest(db, pendingId).catch(() => null);
      if (r?.device) finishDevice({ deviceId: r.device.id, role: r.device.role, label: r.device.label });
      else if (r && r.request.status !== "pending") setError("La solicitud ya no es válida. Vuelve a escanear el QR de gerente.");
    }, 5_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingId]);

  const finishDevice = (d: DeviceInfo) => {
    saveDevice(d);
    setDevice(d);
    clearUrl();
    void resolve();
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    saveDevice(null);
    setDevice(null);
    await signOut(db);
    setScreen({ kind: "login" });
  };

  const repository = useMemo(
    () => (screen.kind === "app" ? withOfflineQueue(createSupabaseRepository(screen.restaurantId), { storage: browserStorage() }) : null),
    [screen],
  );

  const errorBox = error && (
    <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-bold text-rose-800 dark:bg-rose-950 dark:text-rose-200">
      {error}
    </p>
  );

  if (screen.kind === "app" && repository) {
    return (
      <RepositoryProvider repository={repository}>
        <App production={{ owner: screen.owner, device: screen.owner ? null : device, onSignOut: leave }} />
      </RepositoryProvider>
    );
  }

  if (screen.kind === "loading") {
    return (
      <Shell>
        <p className="flex items-center justify-center gap-2 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" /> Cargando…
        </p>
      </Shell>
    );
  }

  if (screen.kind === "login") return <LoginScreen sentTo={screen.sentTo} note={screen.note} error={errorBox} busy={busy} onSend={(email) => run(async () => {
    await signInManagerWithEmail(db, email, appBase());
    setScreen({ kind: "login", sentTo: email });
  })} />;

  if (screen.kind === "bind") return <BindScreen error={errorBox} busy={busy} onCancel={() => (clearUrl(), void resolve())} onBind={(label) => run(async () => {
    const res = await bindDeviceWithToken(db, screen.token, label);
    if (res.status === "pending_approval") return setScreen({ kind: "manager_pending", request: res.request });
    finishDevice({ deviceId: res.device.id, role: res.device.role, label: res.device.label });
  })} />;

  if (screen.kind === "manager_pending") {
    return <ManagerPendingScreen request={screen.request} error={errorBox} busy={busy} onCancel={leave} onCode={(code) => run(async () => {
      const d = await confirmManagerBinding(db, screen.request.id, code);
      finishDevice({ deviceId: d.id, role: d.role, label: d.label });
    })} />;
  }

  if (screen.kind === "pick") {
    return (
      <Shell>
        <p className="text-center font-bold">¿Qué local quieres abrir?</p>
        {screen.options.map((o, i) => (
          <button key={o.restaurantId} type="button" className={secondary} onClick={() => setScreen({ kind: "app", restaurantId: o.restaurantId, owner: true })}>
            <Store className="h-4 w-4" /> Local {i + 1} · {o.role}
          </button>
        ))}
        <button type="button" className={secondary} onClick={leave}>
          <LogOut className="h-4 w-4" /> Cerrar sesión
        </button>
      </Shell>
    );
  }

  if (screen.kind === "onboarding") {
    return (
      <OnboardingProvider onboarding={createSupabaseOnboarding()}>
        <div className="min-h-screen bg-slate-100 p-4 dark:bg-slate-950">
          <div className="mx-auto max-w-xl space-y-3">
            <p className="text-center text-sm text-slate-500">
              Has entrado como <b>{screen.email}</b>. Tu email todavía no tiene ningún local: date de alta con tu código de activación.
            </p>
            <OnboardingForm
              defaultEmail={screen.email}
              onCancel={leave}
              onDone={(result, form) =>
                setScreen({ kind: "welcome", restaurantId: result.restaurantId, restaurantName: form.restaurantName.trim(), ownerName: form.ownerName.trim() })
              }
            />
          </div>
        </div>
      </OnboardingProvider>
    );
  }

  if (screen.kind !== "welcome") return null;
  // Bienvenida tras el alta: la hoja de QR se imprime desde Equipo una vez dentro.
  return (
    <div className="min-h-screen bg-slate-100 p-4 dark:bg-slate-950">
      <div className="mx-auto max-w-2xl">
        <WelcomeGuide
          restaurantName={screen.restaurantName}
          ownerName={screen.ownerName}
          onPrintSheet={() => setScreen({ kind: "app", restaurantId: screen.restaurantId, owner: true })}
          onEnter={() => setScreen({ kind: "app", restaurantId: screen.restaurantId, owner: true })}
        />
      </div>
    </div>
  );
}

function LoginScreen({ sentTo, note, error, busy, onSend }: { sentTo?: string; note?: string; error: ReactNode; busy: boolean; onSend: (email: string) => void }) {
  const [email, setEmail] = useState("");
  return (
    <Shell>
      {note && <p className="rounded-2xl bg-amber-100 px-4 py-2 text-sm font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">{note}</p>}
      <section className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
        <p className="flex items-center gap-2 font-extrabold">
          <QrCode className="h-5 w-5 text-emerald-600" /> Camarero o cocina
        </p>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Escanea con la cámara del móvil el QR que hay en la barra o en la cocina. No hace falta cuenta.
        </p>
      </section>
      <section className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
        <p className="flex items-center gap-2 font-extrabold">
          <Mail className="h-5 w-5 text-indigo-600" /> Dueño o gerente
        </p>
        {sentTo ? (
          <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400" role="status">
            Te hemos enviado un enlace a {sentTo}. Ábrelo en este dispositivo para entrar.
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-300">Te enviamos un enlace para entrar, sin contraseña. También sirve para dar de alta tu local.</p>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@email.com" aria-label="Email" className={input} autoComplete="email" />
          </>
        )}
        {error}
        {!sentTo && (
          <button type="button" className={primary} disabled={busy || !/^\S+@\S+\.\S+$/.test(email)} onClick={() => onSend(email.trim())}>
            <Mail className="h-5 w-5" /> Enviarme el enlace
          </button>
        )}
      </section>
      <div className="flex justify-center">
        <InstallAppButton />
      </div>
      <a href={`${import.meta.env.BASE_URL}?demo`} className="block text-center text-sm font-bold text-emerald-700 underline dark:text-emerald-400">
        Ver la demo (Bar La Esquina)
      </a>
    </Shell>
  );
}

function BindScreen({ error, busy, onBind, onCancel }: { error: ReactNode; busy: boolean; onBind: (label: string) => void; onCancel: () => void }) {
  const [label, setLabel] = useState("");
  return (
    <Shell>
      <p className="text-center text-lg font-extrabold">Vincular este dispositivo</p>
      <p className="text-center text-sm text-slate-500">Ponle un nombre para que el gerente sepa cuál es (p. ej. «Móvil de Lucía» o «Tablet cocina»).</p>
      <input value={label} onChange={(e) => setLabel(e.target.value.slice(0, 40))} placeholder="Nombre del dispositivo" aria-label="Nombre del dispositivo" className={input} />
      {error}
      <button type="button" className={primary} disabled={busy || label.trim().length < 2} onClick={() => onBind(label.trim())}>
        <QrCode className="h-5 w-5" /> Vincular
      </button>
      <button type="button" className={secondary} onClick={onCancel}>
        Cancelar
      </button>
    </Shell>
  );
}

function ManagerPendingScreen({
  request,
  error,
  busy,
  onCode,
  onCancel,
}: {
  request: ManagerBindRequest;
  error: ReactNode;
  busy: boolean;
  onCode: (code: string) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  return (
    <Shell>
      <p className="text-center text-lg font-extrabold">Acceso de gerente</p>
      <p className="text-center text-sm text-slate-600 dark:text-slate-300">
        Hemos enviado un código de 6 dígitos a <b>{request.sentTo}</b>. Escríbelo aquí, o pide a un gerente que lo apruebe desde Equipo.
      </p>
      <input
        inputMode="numeric"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        placeholder="000000"
        aria-label="Código del email"
        className={`${input} text-center text-2xl tracking-[0.4em]`}
      />
      {error}
      <button type="button" className={primary} disabled={busy || code.length !== 6} onClick={() => onCode(code)}>
        <KeyRound className="h-5 w-5" /> Confirmar
      </button>
      <p className="flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Esperando también la aprobación de un gerente…
      </p>
      <button type="button" className={secondary} onClick={onCancel}>
        Cancelar
      </button>
    </Shell>
  );
}
