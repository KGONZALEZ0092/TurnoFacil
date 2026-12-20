import type { ClockAction, StaffRole } from "../../domain";

/** Botones y pestañas grandes (≥ 48 px) para usar con prisa o con las manos húmedas. */
export const bigBtn = (tone: "primary" | "neutral" | "danger" | "warn" = "neutral") =>
  `inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-extrabold transition active:scale-[0.98] disabled:opacity-50 ${
    {
      primary: "bg-emerald-600 text-white hover:bg-emerald-700",
      neutral: "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100",
      danger: "bg-rose-600 text-white hover:bg-rose-700",
      warn: "bg-amber-400 text-slate-950 hover:bg-amber-500",
    }[tone]
  }`;

export const tabBtn = (active: boolean) =>
  `min-h-12 shrink-0 rounded-2xl px-4 text-sm font-extrabold transition ${
    active ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
  }`;

export const card = "rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900";

export const ROLE_LABEL: Record<StaffRole, string> = {
  owner: "Dueño",
  manager: "Gerente",
  waiter: "Sala",
  kitchen: "Cocina / Barra",
};

export const CLOCK_ACTION_LABEL: Record<ClockAction, string> = {
  in: "Entrada",
  pause: "Pausa",
  resume: "Vuelta de pausa",
  out: "Salida",
};

export const CLOCK_ACTION_TONE: Record<ClockAction, string> = {
  in: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  pause: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
  resume: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  out: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300",
};

const pad = (n: number) => String(n).padStart(2, "0");
export const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const DAY = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
export const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${DAY[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
};

/** Descarga un CSV (con BOM para que Excel respete las tildes). */
export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
