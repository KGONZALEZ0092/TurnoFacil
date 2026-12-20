import { useEffect, useMemo, useState } from "react";
import { clockStateOf, buildWorkSessions, fmtMinutes, toLocalDate, type Staff, type TimeEntry } from "../../domain";
import { useRepoQuery } from "../../repositories/react";
import { CLOCK_ACTION_LABEL, CLOCK_ACTION_TONE, ROLE_LABEL, card, hhmm, shortDate } from "./ui";

const STATE_META = {
  working: { label: "Trabajando", tone: "bg-emerald-500" },
  paused: { label: "En pausa", tone: "bg-amber-400" },
  out: { label: "Fuera", tone: "bg-slate-300 dark:bg-slate-600" },
} as const;

/** Quién está trabajando ahora y cada entrada, pausa y salida de las últimas 24 h, en directo. */
export function NowTab({ staff }: { staff: Staff[] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // 48 h hacia atrás: basta para saber el estado actual (ningún turno dura tanto).
  const { data: entries } = useRepoQuery(
    ["time_entries"],
    (r) => r.listTimeEntries({ from: new Date(Date.now() - 48 * 3_600_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString() }),
    [] as TimeEntry[],
  );
  const { data: todayShifts } = useRepoQuery(
    ["rota"],
    (r) => {
      const today = toLocalDate(new Date());
      return r.listRotaShifts({ from: today, to: today });
    },
    [],
  );

  const name = useMemo(() => new Map(staff.map((s) => [s.id, s.fullName])), [staff]);
  const open = useMemo(() => {
    const m = new Map(buildWorkSessions(entries, now).filter((s) => s.end === null).map((s) => [s.staffId, s]));
    return m;
  }, [entries, now]);
  const feed = useMemo(
    () => entries.filter((e) => Date.parse(e.at) >= now - 24 * 3_600_000).sort((a, b) => b.at.localeCompare(a.at)),
    [entries, now],
  );
  const active = staff.filter((s) => s.active);
  const working = active.filter((s) => clockStateOf(entries, s.id) !== "out").length;
  const scheduledNotIn = todayShifts.filter((sh) => Date.parse(sh.startsAt) <= now && Date.parse(sh.endsAt) > now && clockStateOf(entries, sh.staffId) === "out");

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <section className={card}>
        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="text-base font-extrabold">Ahora en el local</h3>
          <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">{working} trabajando</span>
        </div>
        {scheduledNotIn.length > 0 && (
          <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
            Con turno ahora y sin fichar: {scheduledNotIn.map((s) => name.get(s.staffId) ?? "—").join(", ")}
          </p>
        )}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {active.map((s) => {
            const state = clockStateOf(entries, s.id);
            const session = open.get(s.id);
            return (
              <li key={s.id} className="flex min-h-14 items-center gap-3 py-2" data-testid={`now-${s.id}`}>
                <span className={`h-3.5 w-3.5 shrink-0 rounded-full ${STATE_META[state].tone}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold">{s.fullName}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{ROLE_LABEL[s.role]}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold">{STATE_META[state].label}</p>
                  {session && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      desde {hhmm(session.start)} · {fmtMinutes(session.workedMinutes)}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={card}>
        <h3 className="mb-3 text-base font-extrabold">Fichajes de las últimas 24 h</h3>
        {feed.length === 0 ? (
          <p className="text-sm text-slate-500">Nadie ha fichado todavía.</p>
        ) : (
          <ol className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1" data-testid="clock-feed">
            {feed.map((e) => (
              <li key={e.id} className="flex min-h-12 items-center gap-3 rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                <span className="w-12 shrink-0 text-base font-extrabold tabular-nums">{hhmm(e.at)}</span>
                <span className={`shrink-0 rounded-lg px-2 py-1 text-xs font-extrabold ${CLOCK_ACTION_TONE[e.action]}`}>
                  {CLOCK_ACTION_LABEL[e.action]}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{name.get(e.staffId) ?? "—"}</span>
                <span className="shrink-0 text-xs text-slate-400">{shortDate(e.at)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
