import { Plus, Trash2 } from "lucide-react";
import { MODIFIER_LIMITS } from "../../domain/menu";

export interface OptionDraft {
  id: string;
  name: string;
  price: string;
}
export interface GroupDraft {
  id: string;
  name: string;
  required: boolean;
  max: number;
  options: OptionDraft[];
}

const newId = () => Math.random().toString(36).slice(2, 9);

/** Plantillas habituales para no escribir lo de siempre. */
const PRESETS: { label: string; group: () => GroupDraft }[] = [
  {
    label: "Punto de la carne",
    group: () => ({
      id: newId(), name: "Punto", required: true, max: 1,
      options: ["Poco hecha", "Al punto", "Muy hecha"].map((name) => ({ id: newId(), name, price: "" })),
    }),
  },
  {
    label: "Tamaño",
    group: () => ({
      id: newId(), name: "Tamaño", required: false, max: 1,
      options: [{ id: newId(), name: "Doble", price: "1,20" }, { id: newId(), name: "Jarra", price: "2,40" }],
    }),
  },
  {
    label: "Extras",
    group: () => ({
      id: newId(), name: "Extras", required: false, max: 3,
      options: [{ id: newId(), name: "Queso", price: "1,00" }, { id: newId(), name: "Bacon", price: "1,50" }],
    }),
  },
  { label: "Vacío", group: () => ({ id: newId(), name: "", required: false, max: 1, options: [{ id: newId(), name: "", price: "" }] }) },
];

const input = "min-h-12 rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800";

/** Grupos de opciones y extras de un producto (p. ej. Punto obligatorio, Extras hasta 3 con suplemento). */
export function ModifierGroupsEditor({ groups, onChange }: { groups: GroupDraft[]; onChange: (g: GroupDraft[]) => void }) {
  const set = (i: number, patch: Partial<GroupDraft>) => onChange(groups.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  const setOpt = (i: number, k: number, patch: Partial<OptionDraft>) =>
    set(i, { options: groups[i].options.map((o, j) => (j === k ? { ...o, ...patch } : o)) });

  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-bold">Opciones y extras</legend>
      {groups.map((g, i) => (
        <div key={g.id} className="space-y-2 rounded-xl border border-indigo-200 p-3 dark:border-indigo-900" data-testid="modifier-group">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={g.name}
              maxLength={MODIFIER_LIMITS.nameMaxLength}
              onChange={(e) => set(i, { name: e.target.value })}
              placeholder="Nombre del grupo (p. ej. Punto)"
              aria-label="Nombre del grupo"
              className={`${input} min-w-0 flex-1 font-bold`}
            />
            <button
              type="button"
              aria-pressed={g.required}
              onClick={() => set(i, { required: !g.required })}
              className={`min-h-12 rounded-xl px-3 text-sm font-bold ${g.required ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800"}`}
            >
              {g.required ? "Obligatorio" : "Opcional"}
            </button>
            <label className="flex items-center gap-1 text-xs font-bold">
              Máx.
              <select value={g.max} onChange={(e) => set(i, { max: Number(e.target.value) })} className={`${input} w-16`} aria-label="Máximo de opciones">
                {Array.from({ length: Math.max(1, g.options.length) }, (_, n) => n + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => onChange(groups.filter((_, j) => j !== i))}
              aria-label={`Quitar el grupo ${g.name || "sin nombre"}`}
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-rose-200 text-rose-700 dark:border-rose-900 dark:text-rose-300"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          {g.options.map((o, k) => (
            <div key={o.id} className="flex items-center gap-2">
              <input
                value={o.name}
                maxLength={MODIFIER_LIMITS.nameMaxLength}
                onChange={(e) => setOpt(i, k, { name: e.target.value })}
                placeholder="Opción"
                aria-label="Nombre de la opción"
                className={`${input} min-w-0 flex-1`}
              />
              <input
                value={o.price}
                onChange={(e) => setOpt(i, k, { price: e.target.value })}
                inputMode="decimal"
                placeholder="+0,00"
                aria-label={`Suplemento de ${o.name || "la opción"} (€)`}
                className={`${input} w-24 text-right`}
              />
              <button
                type="button"
                disabled={g.options.length <= 1}
                onClick={() => set(i, { options: g.options.filter((_, j) => j !== k), max: Math.min(g.max, Math.max(1, g.options.length - 1)) })}
                aria-label={`Quitar la opción ${o.name}`}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-200 disabled:opacity-30 dark:border-slate-700"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          {g.options.length < MODIFIER_LIMITS.options && (
            <button
              type="button"
              onClick={() => set(i, { options: [...g.options, { id: newId(), name: "", price: "" }] })}
              className="inline-flex min-h-12 items-center gap-1 rounded-xl border border-dashed border-slate-300 px-3 text-sm font-bold dark:border-slate-600"
            >
              <Plus className="h-4 w-4" /> Añadir opción
            </button>
          )}
        </div>
      ))}
      {groups.length < MODIFIER_LIMITS.groups && (
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange([...groups, p.group()])}
              className="inline-flex min-h-12 items-center gap-1 rounded-xl bg-indigo-50 px-3 text-sm font-bold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
            >
              <Plus className="h-4 w-4" /> {p.label}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
