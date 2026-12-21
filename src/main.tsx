import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { ProductionApp } from "./app/ProductionApp";
import { createDemoRepository, createSupabaseGuestMenu, isSupabaseConfigured } from "./repositories";
import { GuestMenuPage } from "./features/guest/GuestMenuPage";
import { memoryStorage, withOfflineQueue } from "./repositories/offline/OfflineRepository";
import { RepositoryProvider } from "./repositories/react";
import { captureInstallPrompt } from "./features/pwa/installPrompt";
import "./index.css";

// Guarda el aviso de instalación del navegador para el botón «Instalar app».
captureInstallPrompt();

// Producción (Supabase) solo si se pide expresamente con VITE_BACKEND=supabase y hay URL y clave en .env:
// así la demo publicada (GitHub Pages) no depende de que la migración esté aplicada.
// Con ?demo en la URL se abre siempre la demo guiada (Bar La Esquina, en memoria).
const wantsDemo = new URLSearchParams(window.location.search).has("demo");
const useSupabase = import.meta.env.VITE_BACKEND === "supabase" && isSupabaseConfigured && !wantsDemo;

function demoApp() {
  // Los enlaces de los QR incluyen la base de despliegue (p. ej. https://usuario.github.io/TurnoFacil).
  const linkBaseUrl = window.location.origin + import.meta.env.BASE_URL.replace(/\/+$/, "");
  const demo = createDemoRepository({ linkBaseUrl });
  // La demo vive en memoria: su cola también (al recargar se reinicia todo).
  const repository = withOfflineQueue(demo, { storage: memoryStorage() });
  return (
    <RepositoryProvider repository={repository} onboarding={demo} guestMenu={demo}>
      <App />
    </RepositoryProvider>
  );
}

// Carta QR del cliente: /carta?t=<token de la mesa>. Página pública, sin la app del equipo.
const basePath = import.meta.env.BASE_URL.replace(/\/+$/, "");
const guestToken = window.location.pathname.replace(basePath, "").replace(/\/+$/, "") === "/carta" ? new URLSearchParams(window.location.search).get("t") : null;

function guestApp(token: string) {
  const service = useSupabase ? createSupabaseGuestMenu() : createDemoRepository();
  return <GuestMenuPage service={service} token={token} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>{guestToken ? guestApp(guestToken) : useSupabase ? <ProductionApp /> : demoApp()}</StrictMode>,
);

// La app abre aunque no haya conexión (service worker con la app en caché).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL });
  });
}
