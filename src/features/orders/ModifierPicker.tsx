import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { formatEur } from "../../domain/money";
import { ALLERGENS, resolveModifiers, type ModifierPick } from "../../domain/menu";
import { COURSES } from "../../domain/order";
import type { Course, MenuItem } from "../../domain/types";

/**
 * Al tocar un producto con opciones (punto, tamaño, extras…): se eligen con botones grandes y se añade.
 * También deja cambiar el tiempo (primeros/segundos/postres) de esa línea.
 */
export function ModifierPicker({
  item,
  note,
  onCancel,
  onConfirm,
  showCourse = true,
}: {
  item: MenuItem;
  note: string | null;
  /** El cliente (carta QR) no elige tiempos: sale con el del producto. */
  showCourse?: boolean;
  onCancel: () => void;
  onConfirm: (picks: ModifierPick[], course: Course | null) => void;
}) {
  const [picks, setPicks] = useState<ModifierPick[]>([]);
  const [course, setCourse] = useState<Course | null>(item.course);
  const resolved = useMemo(() => resolveModifiers(item, picks), [item, picks]);

  const toggle = (groupId: string, optionId: string, max: number) => {
    setPicks((prev) => {
      const has = prev.some((p) => p.groupId === groupId && p.optionId === optionId);
      if (has) return prev.filter((p) => !(p.groupId === groupId && p.optionId === optionId));
      const inGroup = prev.filter((p) => p.groupId === groupId);
      // Grupo de una sola opción: tocar otra la cambia.
      if (max === 1) return [...prev.filter((p) => p.groupId !== groupId), { groupId, optionId }];
      if (inGroup.length >= max) return prev;
      return [...prev, { groupId, optionId }];
    });
  };

  const allergens = ALLERGENS.filter((a) => item.allergens.includes(a.id));

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Opciones de ${item.name}`}
        className="flex max-h-[92vh] w-full max-w-md flex-col rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-slate-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h3 className="text-lg font-extrabold">{item.name}</h3>
            {note && <p className="text-sm font-bold text-amber-700 dark:text-amber-300">Nota: {note}</p>}
            {allergens.length > 0 && (
              <p className="mt-1 text-sm font-bold text-rose-700 dark:text-rose-300">Alérgenos: {allergens.map((a) => a.label).join(", ")}</p>
            )}
          </div>
          <button type="button" onClick={onCancel} aria-label="Cerrar" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto">
          {item.modifierGroups.map((g) => {
            const chosen = picks.filter((p) => p.groupId === g.id).length;
            return (
              <fieldset key={g.id}>
                <legend className="mb-1.5 text-sm font-extrabold">
                  {g.name}{" "}
                  <span className="font-semibold text-slate-500">
                    {g.min > 0 ? (g.max === 1 ? "· elige una" : `· elige de ${g.min} a ${g.max}`) : g.max === 1 ? "· opcional" : `· hasta ${g.max}`}
                  </span>
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  {g.options.map((o) => {
                    const on = picks.some((p) => p.groupId === g.id && p.optionId === o.id);
                    const full = !on && g.max > 1 && chosen >= g.max;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        aria-pressed={on}
                        disabled={full}
                        onClick={() => toggle(g.id, o.id, g.max)}
                        className={`min-h-14 rounded-xl border-2 px-3 py-2 text-left text-base font-bold disabled:opacity-40 ${
                          on ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 dark:border-slate-700"
                        }`}
                      >
                        {o.name}
                        {o.priceCents > 0 && <span className={`block text-sm ${on ? "text-indigo-100" : "text-slate-500"}`}>+{formatEur(o.priceCents)}</span>}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}

          {showCourse && <fieldset>
            <legend className="mb-1.5 text-sm font-extrabold">¿Cuándo sale?</legend>
            <div className="grid grid-cols-4 gap-1.5">
              {[{ id: null, short: "Ya" }, ...COURSES].map((c) => (
                <button
                  key={String(c.id)}
                  type="button"
                  aria-pressed={course === c.id}
                  onClick={() => setCourse(c.id as Course | null)}
                  className={`min-h-12 rounded-xl text-sm font-bold ${course === c.id ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"}`}
                >
                  {c.short}
                </button>
              ))}
            </div>
          </fieldset>}
        </div>

        {!resolved.ok && picks.length > 0 && <p className="mt-2 text-sm font-bold text-amber-700 dark:text-amber-300">{resolved.error}</p>}
        <button
          type="button"
          disabled={!resolved.ok}
          onClick={() => onConfirm(picks, course)}
          className="mt-3 min-h-14 w-full rounded-xl bg-emerald-600 text-lg font-extrabold text-white disabled:opacity-40"
        >
          Añadir · {formatEur(resolved.ok ? resolved.unitPriceCents : item.priceCents)}
        </button>
      </div>
    </div>
  );
}
