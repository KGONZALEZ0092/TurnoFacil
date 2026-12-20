import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { createDemoRepository } from "./repositories";
import { RepositoryProvider } from "./repositories/react";
import "./index.css";

// De momento la app arranca siempre en la demo guiada (Bar La Esquina, en memoria).
// Cuando el acceso con Supabase esté listo, aquí se elegirá createSupabaseRepository(restaurantId).
// Los enlaces de los QR incluyen la base de despliegue (p. ej. https://usuario.github.io/TurnoFacil).
const linkBaseUrl = window.location.origin + import.meta.env.BASE_URL.replace(/\/+$/, "");
const repository = createDemoRepository({ linkBaseUrl });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RepositoryProvider repository={repository} onboarding={repository}>
      <App />
    </RepositoryProvider>
  </StrictMode>,
);
