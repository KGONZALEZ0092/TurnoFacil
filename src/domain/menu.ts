import type { Cents, MenuCategory, MenuItem, Station } from "./types";

export const MENU_CATEGORIES: readonly { id: MenuCategory; label: string; defaultStation: Station }[] = [
  { id: "drinks", label: "Bebidas", defaultStation: "bar" },
  { id: "tapas", label: "Tapas", defaultStation: "kitchen" },
  { id: "food", label: "Platos", defaultStation: "kitchen" },
];

export const STATION_LABEL: Record<Station, string> = { bar: "Barra", kitchen: "Cocina" };

export const MENU_LIMITS = {
  nameMaxLength: 60,
  /** 1.000 € por unidad: suficiente para cualquier bar y evita errores de tecleo (p. ej. 250 en vez de 2,50). */
  maxPriceCents: 100_000,
} as const;

export interface MenuItemInput {
  id?: string;
  name: string;
  category: MenuCategory;
  priceCents: Cents;
  station: Station;
  active?: boolean;
  sortOrder?: number;
}

/** Valida y normaliza un producto de la carta. Devuelve el mensaje de error o el producto limpio. */
export function validateMenuItemInput(input: MenuItemInput): { ok: true; value: MenuItemInput } | { ok: false; error: string } {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Pon un nombre al producto" };
  if (name.length > MENU_LIMITS.nameMaxLength) {
    return { ok: false, error: `El nombre no puede pasar de ${MENU_LIMITS.nameMaxLength} caracteres` };
  }
  if (!MENU_CATEGORIES.some((c) => c.id === input.category)) return { ok: false, error: "Categoría no válida" };
  if (input.station !== "bar" && input.station !== "kitchen") return { ok: false, error: "Elige si va a barra o a cocina" };
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) return { ok: false, error: "Precio no válido" };
  if (input.priceCents > MENU_LIMITS.maxPriceCents) return { ok: false, error: "El precio parece demasiado alto (máx. 1.000 €)" };
  return { ok: true, value: { ...input, name } };
}

/** Orden de la carta: por categoría (Bebidas, Tapas, Platos) y después por `sortOrder` y nombre. */
export function sortMenu(items: readonly MenuItem[]): MenuItem[] {
  const catIndex = (c: MenuCategory) => MENU_CATEGORIES.findIndex((x) => x.id === c);
  return [...items].sort(
    (a, b) => catIndex(a.category) - catIndex(b.category) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "es"),
  );
}

/** Notas rápidas para la comanda, según la categoría que se está pidiendo. */
export const QUICK_NOTES: Record<MenuCategory, readonly string[]> = {
  drinks: ["sin hielo", "con hielo", "sin gas", "del tiempo", "con limón"],
  tapas: ["para compartir", "sin gluten", "sin picante", "aparte"],
  food: ["poco hecho", "al punto", "muy hecho", "sin gluten", "sin sal"],
};
