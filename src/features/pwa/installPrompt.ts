/**
 * Instalación de la PWA («Añadir a pantalla de inicio»).
 * - Chrome/Edge/Android lanzan `beforeinstallprompt` muy pronto: lo guardamos al arrancar
 *   (`captureInstallPrompt` en main.tsx) y lo usamos cuando la persona pulsa «Instalar app».
 *   Así tampoco sale la barra automática del navegador (p. ej. en la carta del cliente).
 * - Safari (iPhone/iPad) no tiene ese evento: se muestran los pasos (Compartir → Añadir a inicio).
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallState = "installed" | "prompt" | "ios" | "unavailable";

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function captureInstallPrompt(win: Window = window): void {
  win.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  win.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    notify();
  });
}

export function isStandalone(win: Window = window): boolean {
  return Boolean(win.matchMedia?.("(display-mode: standalone)").matches || (win.navigator as { standalone?: boolean }).standalone);
}

export function isIos(nav: Pick<Navigator, "userAgent" | "maxTouchPoints"> = navigator): boolean {
  return /iphone|ipad|ipod/i.test(nav.userAgent) || (/macintosh/i.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

export function installState(win: Window = window): InstallState {
  if (installed || isStandalone(win)) return "installed";
  if (deferred) return "prompt";
  if (isIos(win.navigator)) return "ios";
  return "unavailable";
}

export function subscribeInstall(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Abre el diálogo de instalación del navegador. Devuelve true si la persona acepta. */
export async function promptInstall(): Promise<boolean> {
  const ev = deferred;
  if (!ev) return false;
  deferred = null; // el evento solo se puede usar una vez
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  notify();
  return outcome === "accepted";
}
