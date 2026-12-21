import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ChangedEntity, Repository } from "./Repository";
import { RepositoryError } from "./Repository";
import type { OnboardingService } from "./Onboarding";
import type { GuestMenuService } from "./GuestMenu";

const RepositoryContext = createContext<Repository | null>(null);
const OnboardingContext = createContext<OnboardingService | null>(null);
const GuestMenuContext = createContext<GuestMenuService | null>(null);

export function RepositoryProvider({
  repository,
  onboarding = null,
  guestMenu = null,
  children,
}: {
  repository: Repository;
  /** Alta de locales nuevos (en demo, el propio DemoMemoryRepository). */
  onboarding?: OnboardingService | null;
  /** Carta QR del cliente, para «Probar como cliente» dentro de la demo. */
  guestMenu?: GuestMenuService | null;
  children: ReactNode;
}) {
  return (
    <RepositoryContext.Provider value={repository}>
      <OnboardingContext.Provider value={onboarding}>
        <GuestMenuContext.Provider value={guestMenu}>{children}</GuestMenuContext.Provider>
      </OnboardingContext.Provider>
    </RepositoryContext.Provider>
  );
}

/** Carta QR del cliente en la misma app (solo demo); en producción el cliente abre /carta en su móvil. */
export function useGuestMenu(): GuestMenuService | null {
  return useContext(GuestMenuContext);
}

/** Servicio de alta de locales, o null si esta instalación no permite altas. */
export function useOnboarding(): OnboardingService | null {
  return useContext(OnboardingContext);
}

export function useRepository(): Repository {
  const repo = useContext(RepositoryContext);
  if (!repo) throw new Error("useRepository debe usarse dentro de <RepositoryProvider>");
  return repo;
}

export interface RepoQuery<T> {
  data: T;
  loading: boolean;
  error: RepositoryError | null;
  reload: () => Promise<void>;
}

/**
 * Lee datos del repositorio y los recarga cuando cambia alguna de las
 * entidades indicadas (Realtime en Supabase, eventos locales en demo).
 * `deps` permite recargar al cambiar parámetros (p. ej. el modo de reparto).
 */
export function useRepoQuery<T>(
  entities: readonly ChangedEntity[],
  load: (repo: Repository) => Promise<T>,
  initial: T,
  deps: readonly unknown[] = [],
): RepoQuery<T> {
  const repo = useRepository();
  const [data, setData] = useState<T>(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<RepositoryError | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const next = await loadRef.current(repo);
      if (id === requestId.current) {
        setData(next);
        setError(null);
      }
    } catch (err) {
      if (id === requestId.current) {
        setError(err instanceof RepositoryError ? err : new RepositoryError("network", String(err)));
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [repo]);

  const entityKey = entities.join(",");
  useEffect(() => {
    void reload();
    const watched = new Set(entityKey.split(","));
    return repo.subscribe((entity) => {
      if (watched.has(entity)) void reload();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, reload, entityKey, ...deps]);

  return { data, loading, error, reload };
}

/** Mensaje legible para mostrar en un toast a partir de cualquier error del repositorio. */
export function repoErrorMessage(err: unknown): string {
  if (err instanceof RepositoryError) return err.message;
  return "No se pudo completar la acción. Revisa la conexión.";
}

/** Solo alta de local (antes de que exista un local y, por tanto, un `Repository`). */
export function OnboardingProvider({ onboarding, children }: { onboarding: OnboardingService; children: ReactNode }) {
  return <OnboardingContext.Provider value={onboarding}>{children}</OnboardingContext.Provider>;
}
