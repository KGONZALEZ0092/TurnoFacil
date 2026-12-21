import type { ElementShape, ElementStyle, FloorElement } from "./types";

export const ELEMENT_STYLES: readonly { id: ElementStyle; label: string }[] = [
  { id: "standard", label: "Estándar" },
  { id: "wood", label: "Madera" },
  { id: "sand", label: "Arena" },
  { id: "terracotta", label: "Terracota" },
  { id: "green", label: "Verde" },
  { id: "blue", label: "Azul" },
  { id: "purple", label: "Morado" },
  { id: "grey", label: "Gris" },
  { id: "contrast", label: "Oscuro" },
];
const STYLE_IDS = new Set<string>(ELEMENT_STYLES.map((s) => s.id));
export const isElementStyle = (v: unknown): v is ElementStyle => typeof v === "string" && STYLE_IDS.has(v);

export const BACKGROUND_OPACITY = { min: 10, max: 100, default: 60 } as const;
/** Comprueba la foto de fondo (formato y tamaño) y la opacidad antes de guardarlas. */
export function validateZoneBackground(input: { image?: { type: string; size: number } | null; opacity?: number }): string | null {
  if (input.image) {
    if (!/^image\/(jpeg|png|webp)$/.test(input.image.type)) return "La foto tiene que ser JPG, PNG o WebP";
    if (input.image.size > BACKGROUND_MAX_BYTES) return "La foto es demasiado grande (máx. 2 MB)";
  }
  if (input.opacity !== undefined && (!Number.isInteger(input.opacity) || input.opacity < BACKGROUND_OPACITY.min || input.opacity > BACKGROUND_OPACITY.max)) {
    return "Transparencia no válida";
  }
  return null;
}

/** Lado mayor de la foto de fondo al guardarla (se reduce en el navegador antes de subirla). */
export const BACKGROUND_MAX_PX = 1600;
export const BACKGROUND_MAX_BYTES = 2_000_000;

export const isStructuralShape = (shape: ElementShape): boolean => shape === "wall" || shape === "column";

/** Solo las mesas y barras admiten comandas y estado de servicio. */
export const isServiceable = (shape: ElementShape): boolean => !isStructuralShape(shape);

const clamp = (val: unknown, min: number, max: number): number => {
  const n = Number(val);
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : min));
};

export const FLOOR_LIMITS = {
  wPct: { min: 2, max: 90 },
  hPct: { min: 2, max: 90 },
  seats: { min: 0, max: 20 },
} as const;

/**
 * Normaliza un elemento del plano: tamaños dentro de límites, el elemento
 * siempre dentro del lienzo, sillas enteras y rotación en [0, 360).
 * Se aplica igual en cliente (al arrastrar) y antes de persistir.
 */
export function normalizeElement(el: FloorElement): FloorElement {
  const wPct = clamp(el.wPct, FLOOR_LIMITS.wPct.min, FLOOR_LIMITS.wPct.max);
  const hPct = clamp(el.hPct, FLOOR_LIMITS.hPct.min, FLOOR_LIMITS.hPct.max);
  const seats = isStructuralShape(el.shape)
    ? 0
    : Math.round(clamp(el.seats, FLOOR_LIMITS.seats.min, FLOOR_LIMITS.seats.max));
  const rot = Number(el.rotationDeg) || 0;
  return {
    ...el,
    wPct,
    hPct,
    xPct: clamp(el.xPct, 0, 100 - wPct),
    yPct: clamp(el.yPct, 0, 100 - hPct),
    seats,
    style: isElementStyle(el.style) ? el.style : "standard",
    rotationDeg: ((rot % 360) + 360) % 360,
  };
}

/** Copia de un elemento al lado del original (sin estado de servicio) para «Duplicar». */
export function duplicateElement(el: FloorElement, id: string, label: string): FloorElement {
  const dx = el.xPct + el.wPct + 2 <= 100 - el.wPct ? el.wPct + 2 : -(el.wPct + 2);
  return normalizeElement({ ...el, id, label, xPct: el.xPct + dx, status: "free" });
}

/** Siguiente nombre libre con el mismo prefijo (M3 → M6 si hay hasta M5). */
export function nextLabel(label: string, used: readonly string[]): string {
  const m = label.match(/^(.*?)(\d+)$/);
  if (!m) {
    let n = 2;
    while (used.includes(`${label} ${n}`)) n++;
    return `${label} ${n}`;
  }
  const nums = used.map((u) => (u.startsWith(m[1]) ? Number(u.slice(m[1].length)) : NaN)).filter(Number.isFinite);
  return `${m[1]}${Math.max(Number(m[2]), ...nums) + 1}`;
}

/** Ajusta una coordenada a la cuadrícula (en %). */
export const snapPct = (value: number, step = 2): number => Math.round(value / step) * step;
