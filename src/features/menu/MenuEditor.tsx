import { useMemo, useState } from "react";
import { Check, EyeOff, Eye, Pencil, Plus, Trash2, X } from "lucide-react";
import { MENU_CATEGORIES, STATION_LABEL, formatEur, type MenuCategory, type MenuItem, type Station } from "../../domain";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";

/** Convierte lo tecleado ("2,5", "2.50", "3") a céntimos; null si no es un precio válido. */
export function parsePriceInput(raw: string): number | null {
  const v = raw.trim().replace(",", ".");
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(v)) return null;
  return Math.round(Number(v) * 100);
}

const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

interface Draft {
  id?: string;
  name: string;
  price: string;
  category: MenuCategory;
  station: Station;
  /** El usuario eligió destino a mano: no lo cambiamos al cambiar de categoría. */
  stationTouched: boolean;
  active: boolean;
}

const emptyDraft = (category: MenuCategory): Draft => ({
  name: "",
  price: "",
  category,
  station: MENU_CATEGORIES.find((c) => c.id === category)!.defaultStation,
  stationTouched: false,
  active: true,
});

const draftFrom = (item: MenuItem): Draft => ({
  id: item.id,
  name: item.name,
  price: centsToInput(item.priceCents),
  category: item.category,
  station: item.station,
  stationTouched: true,
  active: item.active,
});

const chip = (active: boolean) =>
  `min-h-12 rounded-xl px-4 text-sm font-bold transition ${
    active ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
  }`;

/** Gestión de la carta (solo gerente): añadir, editar precios, marcar agotado y quitar productos. */
export function MenuEditor({ onToast }: { onToast: (msg: string) => void }) {
  const repo = useRepository();
  const { data: items, loading } = useRepoQuery(["menu"], (r) => r.listMenuItems({ includeUnavailable: true }), [] as MenuItem[]);
  const [filter, setFilter] = useState<MenuCategory | "all">("all");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const groups = useMemo(
    () =>
      MENU_CATEGORIES.filter((c) => filter === "all" || c.id === filter).map((c) => ({
        ...c,
        items: items.filter((i) => i.category === c.id),
      })),
    [items, filter],
  );

  const openNew = () => {
    setDraft(emptyDraft(filter === "all" ? "drinks" : filter));
    setFormError(null);
    setConfirmDeleteId(null);
  };

  const save = async () => {
    if (!draft) return;
    const priceCents = parsePriceInput(draft.price);
    if (priceCents === null) {
      setFormError("Escribe el precio en euros, p. ej. 2,50");
      return;
    }
    setSaving(true);
    try {
      const saved = await repo.upsertMenuItem({
        id: draft.id,
        name: draft.name,
        category: draft.category,
        priceCents,
        station: draft.station,
        active: draft.active,
      });
      onToast(draft.id ? `${saved.name} actualizado · ${formatEur(saved.priceCents)}` : `${saved.name} añadido a la carta`);
      setDraft(null);
      setFormError(null);
    } catch (err) {
      setFormError(repoErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleAvailable = async (item: MenuItem) => {
    try {
      await repo.upsertMenuItem({ ...item, active: !item.active });
      onToast(item.active ? `${item.name}: agotado` : `${item.name}: disponible`);
    } catch (err) {
      onToast(repoErrorMessage(err));
    }
  };

  const remove = async (item: MenuItem) => {
    try {
      await repo.deleteMenuItem(item.id);
      onToast(`${item.name} quitado de la carta`);
      setConfirmDeleteId(null);
      if (draft?.id === item.id) setDraft(null);
    } catch (err) {
      onToast(repoErrorMessage(err));
    }
  };

  const form = draft && (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="space-y-3 rounded-2xl border-2 border-emerald-400 bg-white p-4 shadow-sm dark:border-emerald-700 dark:bg-slate-900"
      aria-label={draft.id ? "Editar producto" : "Nuevo producto"}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-extrabold">{draft.id ? "Editar producto" : "Nuevo producto"}</h3>
        <button type="button" onClick={() => setDraft(null)} className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Cerrar">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block text-xs font-bold sm:col-span-2">
          Nombre
          <input
            autoFocus
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            maxLength={60}
            placeholder="p. ej. Vermut de grifo"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
          />
        </label>
        <label className="block text-xs font-bold">
          Precio (€)
          <input
            value={draft.price}
            onChange={(e) => setDraft({ ...draft, price: e.target.value })}
            inputMode="decimal"
            placeholder="0,00"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-right text-sm font-black dark:border-slate-700 dark:bg-slate-800"
          />
        </label>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <fieldset>
          <legend className="mb-1 text-xs font-bold">Categoría</legend>
          <div className="flex flex-wrap gap-1.5">
            {MENU_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={draft.category === c.id}
                onClick={() =>
                  setDraft({ ...draft, category: c.id, station: draft.stationTouched ? draft.station : c.defaultStation })
                }
                className={chip(draft.category === c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-xs font-bold">Se prepara en</legend>
          <div className="flex flex-wrap gap-1.5">
            {(["bar", "kitchen"] as const).map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={draft.station === st}
                onClick={() => setDraft({ ...draft, station: st, stationTouched: true })}
                className={chip(draft.station === st)}
              >
                {STATION_LABEL[st]}
              </button>
            ))}
            {draft.id && (
              <button
                type="button"
                aria-pressed={!draft.active}
                onClick={() => setDraft({ ...draft, active: !draft.active })}
                className={`min-h-12 rounded-xl px-4 text-sm font-bold ${draft.active ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200" : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200"}`}
              >
                {draft.active ? "Disponible" : "Agotado"}
              </button>
            )}
          </div>
        </fieldset>
      </div>
      {formError && <p role="alert" className="text-xs font-bold text-rose-700 dark:text-rose-300">{formError}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          <Check className="h-4 w-4" /> {draft.id ? "Guardar cambios" : "Añadir a la carta"}
        </button>
        <button
          type="button"
          onClick={() => setDraft(null)}
          className="min-h-[48px] rounded-xl border border-slate-300 px-4 text-sm font-bold dark:border-slate-700"
        >
          Cancelar
        </button>
      </div>
      {draft.id && <p className="text-[11px] text-slate-500">El nuevo precio se aplica a lo que se pida a partir de ahora; lo ya pedido mantiene su precio.</p>}
    </form>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setFilter("all")} className={chip(filter === "all")}>
            Toda la carta
          </button>
          {MENU_CATEGORIES.map((c) => (
            <button key={c.id} type="button" onClick={() => setFilter(c.id)} className={chip(filter === c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-sm font-extrabold text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" /> Añadir producto
        </button>
      </div>

      {draft && !draft.id && form}

      {loading && items.length === 0 ? (
        <p className="py-8 text-center text-xs text-slate-500">Cargando carta…</p>
      ) : (
        groups.map((g) => (
          <section key={g.id} className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-slate-100 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:border-slate-800">
              {g.label} · {g.items.length}
            </h3>
            {g.items.length === 0 ? (
              <p className="px-4 py-5 text-center text-xs text-slate-500">No hay productos en {g.label.toLowerCase()}.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {g.items.map((item) =>
                  draft?.id === item.id ? (
                    <li key={item.id} className="p-2">
                      {form}
                    </li>
                  ) : (
                    <li key={item.id} className={`flex items-center justify-between gap-2 px-4 py-2.5 ${item.active ? "" : "bg-slate-50 dark:bg-slate-950/40"}`}>
                      <div className="min-w-0 flex-1">
                        <div className={`truncate text-sm font-bold ${item.active ? "" : "text-slate-400 line-through"}`}>{item.name}</div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-black text-slate-900 sm:hidden dark:text-slate-100">{formatEur(item.priceCents)}</span>
                          <span>{STATION_LABEL[item.station]}</span>
                          {!item.active && <span className="rounded-full bg-rose-100 px-2 py-0.5 font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">Agotado</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="hidden w-20 text-right text-sm font-black sm:inline">{formatEur(item.priceCents)}</span>
                        {confirmDeleteId === item.id ? (
                          <>
                            <span className="text-xs font-bold text-rose-700 dark:text-rose-300">¿Quitar?</span>
                            <button type="button" onClick={() => void remove(item)} className="min-h-12 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white">
                              Sí, quitar
                            </button>
                            <button type="button" onClick={() => setConfirmDeleteId(null)} className="min-h-12 rounded-xl border border-slate-300 px-4 text-sm font-bold dark:border-slate-700">
                              No
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void toggleAvailable(item)}
                              title={item.active ? "Marcar agotado" : "Marcar disponible"}
                              aria-label={item.active ? `Marcar ${item.name} como agotado` : `Marcar ${item.name} como disponible`}
                              className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              {item.active ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDraft(draftFrom(item));
                                setFormError(null);
                                setConfirmDeleteId(null);
                              }}
                              aria-label={`Editar ${item.name}`}
                              className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              aria-label={`Quitar ${item.name}`}
                              className="flex h-12 w-12 items-center justify-center rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  ),
                )}
              </ul>
            )}
          </section>
        ))
      )}
    </div>
  );
}
