import { CalendarPlus, Minus, Phone, Plus, UserPlus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { isServiceable } from "../../domain/floor";
import {
  DEFAULT_DURATION_MIN,
  RESERVATION_STATUS_LABEL,
  isLate,
  sortReservations,
  suggestTables,
  waitingMinutes,
  type Reservation,
  type ReservationKind,
} from "../../domain/reservations";
import { addDays, toLocalDate } from "../../domain/rota";
import type { FloorElement } from "../../domain/types";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";
import { bigBtn, card, tabBtn } from "../team/ui";

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
const dayRange = (date: string) => {
  const from = new Date(`${date}T00:00:00`);
  return { from: from.toISOString(), to: new Date(from.getTime() + 86_400_000 - 1).toISOString() };
};
const TIMES = ["13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "20:00", "20:30", "21:00", "21:30", "22:00", "22:30"];
const input = "min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base dark:border-slate-600 dark:bg-slate-800";

interface Draft {
  id?: string;
  kind: ReservationKind;
  name: string;
  phone: string;
  partySize: number;
  date: string;
  time: string;
  durationMin: number;
  tableIds: string[];
  note: string;
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-slate-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-extrabold">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PartyStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Una persona menos" disabled={value <= 1} onClick={() => onChange(value - 1)} className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 disabled:opacity-30 dark:border-slate-600">
        <Minus className="h-4 w-4" />
      </button>
      <span className="w-24 text-center text-lg font-black" data-testid="party-size">{value} {value === 1 ? "persona" : "personas"}</span>
      <button type="button" aria-label="Una persona más" onClick={() => onChange(Math.min(60, value + 1))} className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600">
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

/** Reservas del día y lista de espera (sala y gerente). */
export function ReservationsPanel({ tables, onToast }: { tables: FloorElement[]; onToast: (msg: string) => void }) {
  const repo = useRepository();
  const today = toLocalDate(new Date());
  const [date, setDate] = useState(today);
  const range = dayRange(date);
  const { data: list } = useRepoQuery(["reservations"], (r) => r.listReservations(range), [] as Reservation[], [range.from, range.to]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [seating, setSeating] = useState<Reservation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const serviceTables = useMemo(() => tables.filter((t) => isServiceable(t.shape)), [tables]);
  const label = (id: string) => tables.find((t) => t.id === id)?.label ?? "?";
  const waiting = list.filter((r) => r.kind === "walkin" && r.status === "waiting").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const bookings = sortReservations(list.filter((r) => r.kind === "booking"));
  const activeCount = bookings.filter((r) => r.status === "booked").reduce((a, r) => a + r.partySize, 0);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      onToast(ok);
      return true;
    } catch (err) {
      onToast(repoErrorMessage(err));
      return false;
    }
  };

  const openNew = (kind: ReservationKind) => {
    const now = new Date();
    setError(null);
    setDraft({
      kind, name: "", phone: "", partySize: 2, date, durationMin: DEFAULT_DURATION_MIN, tableIds: [], note: "",
      time: kind === "walkin" ? "" : (TIMES.find((t) => date !== today || t > `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`) ?? "21:00"),
    });
  };
  const openEdit = (r: Reservation) => {
    const d = new Date(r.at);
    setError(null);
    setDraft({
      id: r.id, kind: r.kind, name: r.name, phone: r.phone ?? "", partySize: r.partySize, date: toLocalDate(d),
      time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
      durationMin: r.durationMin, tableIds: r.tableIds, note: r.note ?? "",
    });
  };

  const draftAt = draft && (draft.kind === "walkin" && !draft.id ? new Date().toISOString() : new Date(`${draft.date}T${draft.time || "00:00"}:00`).toISOString());
  const suggested = useMemo(
    () => (draft && draftAt ? suggestTables(draft.partySize, draftAt, draft.durationMin, serviceTables, list, { excludeId: draft.id }) : []),
    [draft, draftAt, serviceTables, list],
  );

  const save = async () => {
    if (!draft || !draftAt) return;
    if (draft.kind === "booking" && !/^\d{2}:\d{2}$/.test(draft.time)) {
      setError("Elige la hora");
      return;
    }
    setBusy(true);
    try {
      await repo.upsertReservation({
        id: draft.id, kind: draft.kind, name: draft.name, phone: draft.phone, partySize: draft.partySize, at: draftAt,
        durationMin: draft.durationMin, tableIds: draft.tableIds, note: draft.note,
      });
      onToast(draft.id ? "Reserva guardada" : draft.kind === "walkin" ? `${draft.name.trim()} en lista de espera` : `Reserva de ${draft.name.trim()} a las ${draft.time}`);
      setDraft(null);
    } catch (err) {
      setError(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const seatCandidates = useMemo(() => {
    if (!seating) return { fit: [] as FloorElement[], other: [] as FloorElement[] };
    const nowIso = new Date().toISOString();
    const fit = suggestTables(seating.partySize, nowIso, seating.durationMin, serviceTables, list, { excludeId: seating.id });
    // Su propia mesa reservada primero.
    fit.sort((a, b) => Number(seating.tableIds.includes(b.id)) - Number(seating.tableIds.includes(a.id)));
    const other = serviceTables.filter((t) => t.status === "free" && !fit.includes(t));
    return { fit, other };
  }, [seating, serviceTables, list]);

  const resCard = (r: Reservation) => {
    const late = isLate(r);
    const active = r.status === "booked" || r.status === "waiting";
    return (
      <li key={r.id} className={`${card} ${active ? "" : "opacity-60"}`} data-testid="reservation">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {r.kind === "booking" && <span className="text-xl font-black tabular-nums">{hhmm(r.at)}</span>}
              <span className="text-base font-extrabold">{r.name}</span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-bold dark:bg-slate-800">{r.partySize} pax</span>
              {r.kind === "walkin" && r.status === "waiting" && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">esperando {waitingMinutes(r)} min</span>
              )}
              {late && <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-sm font-black text-slate-950">Llega tarde</span>}
              {!active && <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-sm font-bold dark:bg-slate-700">{RESERVATION_STATUS_LABEL[r.status]}</span>}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
              {r.tableIds.length > 0 && <span>Mesa {r.tableIds.map(label).join(" + ")}</span>}
              {r.phone && (
                <a href={`tel:${r.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 font-bold text-sky-700 underline dark:text-sky-300">
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" /> {r.phone}
                </a>
              )}
              {r.note && <span className="rounded-md bg-amber-50 px-1.5 font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">{r.note}</span>}
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {active ? (
            <>
              <button type="button" onClick={() => setSeating(r)} className={bigBtn("primary")}>Sentar</button>
              {r.kind === "booking" && (
                <button type="button" onClick={() => void run(() => repo.setReservationStatus(r.id, "no_show"), `${r.name}: no vino`)} className={bigBtn("warn")}>
                  No vino
                </button>
              )}
              <button type="button" onClick={() => openEdit(r)} className={bigBtn()}>Editar</button>
              <button
                type="button"
                onClick={() => void run(() => repo.setReservationStatus(r.id, "cancelled"), r.kind === "walkin" ? `${r.name} sale de la lista` : "Reserva cancelada")}
                className={bigBtn()}
              >
                {r.kind === "walkin" ? "Se fue" : "Cancelar"}
              </button>
            </>
          ) : (
            r.status !== "seated" && (
              <button
                type="button"
                onClick={() => void run(() => repo.setReservationStatus(r.id, r.kind === "walkin" ? "waiting" : "booked"), "Reserva activa de nuevo")}
                className={bigBtn()}
              >
                Reactivar
              </button>
            )
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-4" data-testid="reservations">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Día">
          <button type="button" aria-pressed={date === today} onClick={() => setDate(today)} className={tabBtn(date === today)}>Hoy</button>
          <button type="button" aria-pressed={date === addDays(today, 1)} onClick={() => setDate(addDays(today, 1))} className={tabBtn(date === addDays(today, 1))}>Mañana</button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Otro día" className="min-h-12 rounded-2xl border border-slate-300 px-3 text-sm font-bold dark:border-slate-600 dark:bg-slate-800" />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => openNew("walkin")} className={bigBtn("warn")}>
            <UserPlus className="h-4 w-4" aria-hidden="true" /> Lista de espera
          </button>
          <button type="button" onClick={() => openNew("booking")} className={bigBtn("primary")}>
            <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Nueva reserva
          </button>
        </div>
      </div>

      {waiting.length > 0 && (
        <section aria-labelledby="waitlist-title">
          <h3 id="waitlist-title" className="mb-2 text-sm font-black uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Lista de espera · {waiting.length}
          </h3>
          <ul className="space-y-2">{waiting.map(resCard)}</ul>
        </section>
      )}

      <section aria-labelledby="bookings-title">
        <h3 id="bookings-title" className="mb-2 text-sm font-black uppercase tracking-wide text-slate-500">
          Reservas · {bookings.filter((r) => r.status === "booked").length} pendientes · {activeCount} personas
        </h3>
        {bookings.length === 0 ? (
          <p className={`${card} text-center text-sm text-slate-500`}>No hay reservas este día.</p>
        ) : (
          <ul className="space-y-2">{bookings.map(resCard)}</ul>
        )}
      </section>

      {draft && (
        <Dialog title={draft.id ? "Editar" : draft.kind === "walkin" ? "Añadir a la lista de espera" : "Nueva reserva"} onClose={() => setDraft(null)}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="block text-sm font-bold">
              Nombre
              <input autoFocus value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={`${input} mt-1`} />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold">Personas</span>
              <PartyStepper value={draft.partySize} onChange={(partySize) => setDraft({ ...draft, partySize })} />
            </div>
            <label className="block text-sm font-bold">
              Teléfono <span className="font-normal text-slate-500">(opcional)</span>
              <input value={draft.phone} inputMode="tel" maxLength={20} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} className={`${input} mt-1`} />
            </label>
            {draft.kind === "booking" && (
              <>
                <label className="block text-sm font-bold">
                  Día
                  <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className={`${input} mt-1`} />
                </label>
                <fieldset>
                  <legend className="mb-1 text-sm font-bold">Hora</legend>
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                    {TIMES.map((t) => (
                      <button key={t} type="button" aria-pressed={draft.time === t} onClick={() => setDraft({ ...draft, time: t })} className={tabBtn(draft.time === t)}>
                        {t}
                      </button>
                    ))}
                  </div>
                  <input type="time" value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} aria-label="Otra hora" className={`${input} mt-1.5`} />
                </fieldset>
                <label className="block text-sm font-bold">
                  Duración
                  <select value={draft.durationMin} onChange={(e) => setDraft({ ...draft, durationMin: Number(e.target.value) })} className={`${input} mt-1`}>
                    {[60, 90, 120, 150, 180].map((m) => (
                      <option key={m} value={m}>{m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`}</option>
                    ))}
                  </select>
                </label>
                <fieldset>
                  <legend className="mb-1 text-sm font-bold">
                    Mesa <span className="font-normal text-slate-500">(opcional · en verde, libres y con sitio)</span>
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    {serviceTables.map((t) => {
                      const on = draft.tableIds.includes(t.id);
                      const fits = suggested.some((s) => s.id === t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setDraft({ ...draft, tableIds: on ? draft.tableIds.filter((x) => x !== t.id) : [...draft.tableIds, t.id] })}
                          className={`min-h-12 rounded-xl border-2 px-3 text-sm font-bold ${
                            on ? "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950" : fits ? "border-emerald-400 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/40" : "border-slate-200 text-slate-500 dark:border-slate-700"
                          }`}
                        >
                          {t.label} <span className="text-xs font-semibold">({t.seats})</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </>
            )}
            <label className="block text-sm font-bold">
              Nota <span className="font-normal text-slate-500">(opcional)</span>
              <input value={draft.note} maxLength={200} placeholder="Trona, celíaco, terraza…" onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={`${input} mt-1`} />
            </label>
            {error && <p role="alert" className="text-sm font-bold text-rose-700 dark:text-rose-300">{error}</p>}
            <button type="submit" disabled={busy} className="min-h-14 w-full rounded-xl bg-emerald-600 text-lg font-extrabold text-white disabled:opacity-50">
              {draft.id ? "Guardar" : draft.kind === "walkin" ? "Apuntar en la lista" : "Guardar reserva"}
            </button>
          </form>
        </Dialog>
      )}

      {seating && (
        <Dialog title={`Sentar a ${seating.name} (${seating.partySize} pax)`} onClose={() => setSeating(null)}>
          {seatCandidates.fit.length === 0 && seatCandidates.other.length === 0 && (
            <p className="py-4 text-center text-sm text-slate-500">No hay mesas libres ahora mismo.</p>
          )}
          {seatCandidates.fit.length > 0 && <p className="mb-1.5 text-sm font-bold">Libres y con sitio</p>}
          <div className="grid grid-cols-3 gap-2">
            {seatCandidates.fit.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={async () => {
                  if (await run(() => repo.seatReservation(seating.id, t.id), `${seating.name} en la mesa ${t.label}`)) setSeating(null);
                }}
                className="min-h-16 rounded-xl border-2 border-emerald-500 bg-emerald-50 text-base font-black dark:bg-emerald-950/40"
              >
                {t.label}
                <span className="block text-xs font-semibold">{t.seats} sillas{seating.tableIds.includes(t.id) ? " · reservada" : ""}</span>
              </button>
            ))}
          </div>
          {seatCandidates.other.length > 0 && (
            <>
              <p className="mb-1.5 mt-3 text-sm font-bold text-slate-500">Otras libres (pocas sillas o reservadas luego)</p>
              <div className="grid grid-cols-3 gap-2">
                {seatCandidates.other.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={async () => {
                      if (await run(() => repo.seatReservation(seating.id, t.id), `${seating.name} en la mesa ${t.label}`)) setSeating(null);
                    }}
                    className="min-h-14 rounded-xl border border-slate-300 text-base font-bold dark:border-slate-600"
                  >
                    {t.label}
                    <span className="block text-xs font-semibold text-slate-500">{t.seats} sillas</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
