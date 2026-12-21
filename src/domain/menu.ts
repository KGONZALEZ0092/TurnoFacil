import type { Allergen, Cents, Course, LineModifier, MenuCategory, MenuItem, ModifierGroup, Station } from "./types";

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
  allergens?: Allergen[];
  modifierGroups?: ModifierGroup[];
  /** undefined = no cambiar; null = sin tiempo. */
  course?: Course | null;
}

/** Alérgenos de declaración obligatoria, con su nombre y una abreviatura para las pantallas pequeñas. */
export const ALLERGENS: readonly { id: Allergen; label: string; short: string }[] = [
  { id: "gluten", label: "Gluten", short: "GLU" },
  { id: "crustaceans", label: "Crustáceos", short: "CRU" },
  { id: "eggs", label: "Huevo", short: "HUE" },
  { id: "fish", label: "Pescado", short: "PES" },
  { id: "peanuts", label: "Cacahuetes", short: "CAC" },
  { id: "soy", label: "Soja", short: "SOJ" },
  { id: "milk", label: "Lácteos", short: "LAC" },
  { id: "nuts", label: "Frutos de cáscara", short: "FCA" },
  { id: "celery", label: "Apio", short: "API" },
  { id: "mustard", label: "Mostaza", short: "MOS" },
  { id: "sesame", label: "Sésamo", short: "SES" },
  { id: "sulphites", label: "Sulfitos", short: "SUL" },
  { id: "lupin", label: "Altramuces", short: "ALT" },
  { id: "molluscs", label: "Moluscos", short: "MOL" },
];
export const ALLERGEN_IDS = ALLERGENS.map((a) => a.id);
export const allergenLabel = (a: Allergen) => ALLERGENS.find((x) => x.id === a)?.label ?? a;
/** Sin repetidos y en el orden oficial. */
export const normalizeAllergens = (list: readonly string[] | null | undefined): Allergen[] =>
  ALLERGEN_IDS.filter((id) => list?.includes(id));

export const MAX_GUESTS = 99;

/** Tiempo por defecto según la categoría: tapas de primero, platos de segundo, bebidas sin tiempo. */
export const defaultCourse = (category: MenuCategory): Course | null => (category === "tapas" ? 1 : category === "food" ? 2 : null);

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
  if (input.allergens?.some((a) => !ALLERGEN_IDS.includes(a))) return { ok: false, error: "Alérgeno no válido" };
  if (input.course !== undefined && input.course !== null && ![1, 2, 3].includes(input.course)) return { ok: false, error: "Tiempo no válido" };
  if (input.modifierGroups) {
    const err = validateModifierGroups(input.modifierGroups);
    if (err) return { ok: false, error: err };
  }
  return { ok: true, value: { ...input, name, allergens: input.allergens ? normalizeAllergens(input.allergens) : undefined } };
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

// ─── Opciones y extras ───────────────────────────────────────────────────────

export const MODIFIER_LIMITS = { groups: 6, options: 12, nameMaxLength: 40, maxExtraCents: 10_000 } as const;

/** Valida los grupos de opciones de un producto (nombres, mínimos/máximos y suplementos). */
export function validateModifierGroups(groups: readonly ModifierGroup[]): string | null {
  if (groups.length > MODIFIER_LIMITS.groups) return `Como mucho ${MODIFIER_LIMITS.groups} grupos de opciones`;
  const ids = new Set<string>();
  for (const g of groups) {
    const name = g.name.trim();
    if (!name || name.length > MODIFIER_LIMITS.nameMaxLength) return "Cada grupo de opciones necesita un nombre corto";
    if (g.options.length === 0) return `«${name}» no tiene opciones`;
    if (g.options.length > MODIFIER_LIMITS.options) return `«${name}»: como mucho ${MODIFIER_LIMITS.options} opciones`;
    if (!Number.isInteger(g.min) || !Number.isInteger(g.max) || g.min < 0 || g.max < 1 || g.min > g.max || g.max > g.options.length) {
      return `«${name}»: mínimo y máximo no cuadran con las opciones`;
    }
    if (ids.has(g.id)) return "Grupo repetido";
    ids.add(g.id);
    for (const o of g.options) {
      if (!o.name.trim() || o.name.trim().length > MODIFIER_LIMITS.nameMaxLength) return `«${name}»: cada opción necesita un nombre corto`;
      if (!Number.isInteger(o.priceCents) || o.priceCents < 0 || o.priceCents > MODIFIER_LIMITS.maxExtraCents) return `«${o.name}»: suplemento no válido`;
      if (ids.has(o.id)) return "Opción repetida";
      ids.add(o.id);
    }
  }
  return null;
}

export interface ModifierPick {
  groupId: string;
  optionId: string;
}

/**
 * Comprueba lo elegido contra la carta y devuelve las opciones copiadas y el precio unitario final.
 * Los obligatorios (min ≥ 1) tienen que venir; nadie puede inventarse un precio.
 */
export function resolveModifiers(
  item: Pick<MenuItem, "name" | "priceCents" | "modifierGroups">,
  picks: readonly ModifierPick[],
): { ok: true; modifiers: LineModifier[]; unitPriceCents: Cents } | { ok: false; error: string } {
  const modifiers: LineModifier[] = [];
  for (const p of picks) {
    const g = item.modifierGroups.find((x) => x.id === p.groupId);
    const o = g?.options.find((x) => x.id === p.optionId);
    if (!g || !o) return { ok: false, error: `Opción no válida para ${item.name}` };
    if (modifiers.some((m) => m.optionId === o.id)) return { ok: false, error: `«${o.name}» repetido` };
    modifiers.push({ groupId: g.id, optionId: o.id, groupName: g.name, name: o.name, priceCents: o.priceCents });
  }
  for (const g of item.modifierGroups) {
    const n = modifiers.filter((m) => m.groupId === g.id).length;
    if (n < g.min) return { ok: false, error: `Elige ${g.name.toLocaleLowerCase("es")} para ${item.name}` };
    if (n > g.max) return { ok: false, error: `${g.name}: como mucho ${g.max}` };
  }
  // Orden estable (el de la carta) para que dos pedidos iguales se agrupen en la misma línea.
  const order = item.modifierGroups.flatMap((g) => g.options.map((o) => o.id));
  modifiers.sort((a, b) => order.indexOf(a.optionId) - order.indexOf(b.optionId));
  return { ok: true, modifiers, unitPriceCents: item.priceCents + modifiers.reduce((a, m) => a + m.priceCents, 0) };
}

/** Texto corto de las opciones elegidas: «Al punto · Queso, Bacon». */
export function modifiersLabel(mods: readonly LineModifier[]): string {
  return mods.map((m) => m.name).join(", ");
}

export const sameModifiers = (a: readonly LineModifier[], b: readonly LineModifier[]) =>
  a.length === b.length && a.every((m, i) => m.optionId === b[i].optionId);
