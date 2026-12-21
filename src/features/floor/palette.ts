import type { ElementStyle } from "../../domain/types";

/** Relleno y borde de cada color del plano (en edición, y siempre en paredes y columnas). */
export const STYLE_FILL: Record<ElementStyle, string> = {
  standard: "",
  wood: "bg-amber-100/90 border-amber-700/70 text-amber-950 dark:bg-amber-950/60 dark:border-amber-500/70 dark:text-amber-100",
  sand: "bg-yellow-50 border-yellow-500/70 text-yellow-950 dark:bg-yellow-950/50 dark:border-yellow-600 dark:text-yellow-100",
  terracotta: "bg-orange-200/90 border-orange-700 text-orange-950 dark:bg-orange-950/60 dark:border-orange-500 dark:text-orange-100",
  green: "bg-emerald-200/90 border-emerald-700 text-emerald-950 dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-100",
  blue: "bg-sky-200/90 border-sky-700 text-sky-950 dark:bg-sky-950/60 dark:border-sky-500 dark:text-sky-100",
  purple: "bg-violet-200/90 border-violet-700 text-violet-950 dark:bg-violet-950/60 dark:border-violet-500 dark:text-violet-100",
  grey: "bg-slate-300/90 border-slate-600 text-slate-950 dark:bg-slate-700 dark:border-slate-400 dark:text-white",
  contrast: "bg-slate-800 border-slate-950 text-white dark:bg-slate-100 dark:border-white dark:text-slate-950",
};

/** Muestra del color (botones del inspector) y franja que identifica la mesa en servicio. */
export const STYLE_SWATCH: Record<ElementStyle, string> = {
  standard: "bg-white border-slate-300",
  wood: "bg-amber-300 border-amber-700",
  sand: "bg-yellow-100 border-yellow-500",
  terracotta: "bg-orange-400 border-orange-700",
  green: "bg-emerald-400 border-emerald-700",
  blue: "bg-sky-400 border-sky-700",
  purple: "bg-violet-400 border-violet-700",
  grey: "bg-slate-400 border-slate-600",
  contrast: "bg-slate-800 border-slate-950",
};

export const styleFill = (style: ElementStyle | undefined) => STYLE_FILL[style ?? "standard"] ?? "";
