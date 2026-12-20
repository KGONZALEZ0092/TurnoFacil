import type { ElementShape, FloorElement } from "./types";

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
    rotationDeg: ((rot % 360) + 360) % 360,
  };
}

/** Ajusta una coordenada a la cuadrícula (en %). */
export const snapPct = (value: number, step = 2): number => Math.round(value / step) * step;
