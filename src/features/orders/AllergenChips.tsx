import { ALLERGENS } from "../../domain/menu";
import type { Allergen } from "../../domain/types";

/** Alérgenos en chips cortos (GLU, HUE…). El nombre completo va en el title y para lectores de pantalla. */
export function AllergenChips({ allergens, size = "sm" }: { allergens: readonly Allergen[]; size?: "sm" | "md" }) {
  if (allergens.length === 0) return null;
  const items = ALLERGENS.filter((a) => allergens.includes(a.id));
  return (
    <span className="inline-flex flex-wrap gap-1" aria-label={`Alérgenos: ${items.map((a) => a.label).join(", ")}`}>
      {items.map((a) => (
        <span
          key={a.id}
          title={a.label}
          aria-hidden="true"
          className={`rounded-md border border-rose-300 bg-rose-50 font-black tracking-tight text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200 ${
            size === "md" ? "px-1.5 py-0.5 text-xs" : "px-1 text-[10px]"
          }`}
        >
          {a.short}
        </span>
      ))}
    </span>
  );
}
