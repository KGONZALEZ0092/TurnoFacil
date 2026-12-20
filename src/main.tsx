import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { ProductionApp } from "./app/ProductionApp";
import { createDemoRepository, isSupabaseConfigured } from "./repositories";
import { memoryStorage, withOfflineQueue } from "./repositories/offline/OfflineRepository";
import { RepositoryProvider } from "./repositories/react";
import "./index.css";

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
    <RepositoryProvider repository={repository} onboarding={demo}>
      <App />
    </RepositoryProvider>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode>{useSupabase ? <ProductionApp /> : demoApp()}</StrictMode>);

// La app abre aunque no haya conexión (service worker con la app en caché).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL });
  });
}
