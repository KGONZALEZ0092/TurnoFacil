import { useState } from "react";
import { addDays, toLocalDate, type RotaShift, type Staff } from "../../domain";
import { useRepoQuery } from "../../repositories/react";
import { NowTab } from "./NowTab";
import { RotaTab } from "./RotaTab";
import { StaffTab } from "./StaffTab";
import { TimesheetTab } from "./TimesheetTab";
import { Tablet } from "lucide-react";
import { bigBtn, tabBtn } from "./ui";

type Tab = "now" | "timesheet" | "rota" | "staff";
const TABS: { id: Tab; label: string }[] = [
  { id: "now", label: "Ahora" },
  { id: "timesheet", label: "Fichajes" },
  { id: "rota", label: "Cuadrante" },
  { id: "staff", label: "Personas" },
];

/** Equipo (solo gerente): quién está trabajando, histórico de fichajes, cuadrante semanal y personas. */
export function TeamPanel({ onToast, onOpenKiosk }: { onToast: (msg: string) => void; onOpenKiosk: () => void }) {
  const [tab, setTab] = useState<Tab>("now");
  const { data: staff } = useRepoQuery(["staff"], (r) => r.listStaff(), [] as Staff[]);
  const today = toLocalDate(new Date());
  const { data: upcoming } = useRepoQuery(["rota"], (r) => r.listRotaShifts({ from: today, to: addDays(today, 60) }), [] as RotaShift[], [today]);
  const swaps = upcoming.filter((s) => s.swap).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 gap-2 overflow-x-auto pb-1" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tabBtn(tab === t.id)} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === "rota" && swaps > 0 && (
                <span className="ml-1.5 rounded-full bg-amber-500 px-2 py-0.5 text-xs font-black text-slate-950" aria-label={`${swaps} cambios pedidos`}>
                  {swaps}
                </span>
              )}
            </button>
          ))}
        </div>
        <button type="button" className={bigBtn()} onClick={onOpenKiosk}>
          <Tablet className="h-4 w-4" /> Abrir kiosco de fichaje
        </button>
      </div>
      {tab === "now" && <NowTab staff={staff} />}
      {tab === "timesheet" && <TimesheetTab staff={staff} onToast={onToast} />}
      {tab === "rota" && <RotaTab staff={staff} onToast={onToast} />}
      {tab === "staff" && <StaffTab staff={staff} onToast={onToast} />}
    </div>
  );
}
