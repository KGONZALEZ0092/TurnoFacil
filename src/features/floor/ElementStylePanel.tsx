import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Minus, Plus } from "lucide-react";
import { ELEMENT_STYLES, FLOOR_LIMITS } from "../../domain/floor";
import type { FloorElement } from "../../domain/types";
import { STYLE_SWATCH } from "./palette";

type Patch = Partial<FloorElement> | ((cur: FloorElement) => Partial<FloorElement>);

/**
 * Controles de edición finos para el elemento seleccionado del plano: color, tamaño exacto (±1 %),
 * mover con flechas y duplicar. Mismos controles en escritorio y en móvil (botones de 44–48 px).
 */
export function ElementStylePanel({
  element,
  onChange,
  onDuplicate,
  compact = false,
}: {
  element: FloorElement;
  /** `recordUndo`: guarda el estado anterior para «Deshacer». */
  onChange: (patch: Patch, recordUndo?: boolean) => void;
  onDuplicate: () => void;
  compact?: boolean;
}) {
  const step = (key: "wPct" | "hPct", d: number) => onChange((c) => ({ [key]: Math.round(c[key]) + d }), true);
  const move = (dx: number, dy: number) => onChange((c) => ({ xPct: c.xPct + dx, yPct: c.yPct + dy }), true);
  const btn = "flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-300 font-bold dark:border-slate-600";

  return (
    <div className="space-y-3 text-sm" data-testid="element-style-panel">
      <fieldset>
        <legend className="mb-1 font-bold">Color</legend>
        <div className={`grid gap-1.5 ${compact ? "grid-cols-5" : "grid-cols-3"}`}>
          {ELEMENT_STYLES.map((s) => {
            const on = (element.style ?? "standard") === s.id;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                aria-label={`Color ${s.label}`}
                title={s.label}
                onClick={() => onChange({ style: s.id }, true)}
                className={`flex min-h-11 items-center gap-1.5 rounded-lg border-2 px-1.5 text-xs font-bold ${on ? "border-indigo-600 ring-2 ring-indigo-300" : "border-slate-200 dark:border-slate-700"}`}
              >
                <span className={`h-5 w-5 shrink-0 rounded-md border-2 ${STYLE_SWATCH[s.id]}`} aria-hidden="true" />
                {!compact && <span className="truncate">{s.label}</span>}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ["wPct", "Ancho", FLOOR_LIMITS.wPct],
            ["hPct", "Alto", FLOOR_LIMITS.hPct],
          ] as const
        ).map(([key, label, lim]) => (
          <div key={key}>
            <span className="mb-1 block font-bold">{label}</span>
            <div className="flex items-center gap-1">
              <button type="button" aria-label={`${label} menos`} disabled={element[key] <= lim.min} onClick={() => step(key, -1)} className={`${btn} disabled:opacity-40`}>
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-12 text-center font-black tabular-nums" data-testid={`size-${key}`}>{Math.round(element[key])}%</span>
              <button type="button" aria-label={`${label} más`} disabled={element[key] >= lim.max} onClick={() => step(key, 1)} className={`${btn} disabled:opacity-40`}>
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-end justify-between gap-2">
        <div>
          <span className="mb-1 block font-bold">Mover</span>
          <div className="grid grid-cols-4 gap-1">
            <button type="button" aria-label="Mover a la izquierda" onClick={() => move(-1, 0)} className={btn}><ArrowLeft className="h-4 w-4" /></button>
            <button type="button" aria-label="Mover arriba" onClick={() => move(0, -1)} className={btn}><ArrowUp className="h-4 w-4" /></button>
            <button type="button" aria-label="Mover abajo" onClick={() => move(0, 1)} className={btn}><ArrowDown className="h-4 w-4" /></button>
            <button type="button" aria-label="Mover a la derecha" onClick={() => move(1, 0)} className={btn}><ArrowRight className="h-4 w-4" /></button>
          </div>
        </div>
        <button type="button" onClick={onDuplicate} className="flex min-h-11 items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 font-bold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
          <Copy className="h-4 w-4" /> Duplicar
        </button>
      </div>
    </div>
  );
}
