import { useState } from "react";
import type { Staff } from "../../domain";
import { useRepoQuery } from "../../repositories/react";
import { NowTab } from "./NowTab";
import { RotaTab } from "./RotaTab";
import { StaffTab } from "./StaffTab";
import { TimesheetTab } from "./TimesheetTab";
import { tabBtn } from "./ui";

type Tab = "now" | "timesheet" | "rota" | "staff";
const TABS: { id: Tab; label: string }[] = [
  { id: "now", label: "Ahora" },
  { id: "timesheet", label: "Fichajes" },
  { id: "rota", label: "Cuadrante" },
  { id: "staff", label: "Personas" },
];

/** Equipo (solo gerente): quién está trabajando, histórico de fichajes, cuadrante semanal y personas. */
export function TeamPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [tab, setTab] = useState<Tab>("now");
  const { data: staff } = useRepoQuery(["staff"], (r) => r.listStaff(), [] as Staff[]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tabBtn(tab === t.id)} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "now" && <NowTab staff={staff} />}
      {tab === "timesheet" && <TimesheetTab staff={staff} />}
      {tab === "rota" && <RotaTab staff={staff} onToast={onToast} />}
      {tab === "staff" && <StaffTab staff={staff} onToast={onToast} />}
    </div>
  );
}
