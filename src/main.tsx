import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { createDemoRepository } from "./repositories";
import { RepositoryProvider } from "./repositories/react";
import "./index.css";

// De momento la app arranca siempre en la demo guiada (Bar La Esquina, en memoria).
// Cuando el acceso con Supabase esté listo, aquí se elegirá createSupabaseRepository(restaurantId).
const repository = createDemoRepository({ linkBaseUrl: window.location.origin });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RepositoryProvider repository={repository} onboarding={repository}>
      <App />
    </RepositoryProvider>
  </StrictMode>,
);
