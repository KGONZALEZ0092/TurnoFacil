import { describe, expect, it } from "vitest";
import { addDays, buildRotaShift, rotaGrid, shiftDate, slotOf, slotTimes, weekDays, weekStart } from "./rota";
import { buildWorkSessions, minutesByStaff, timeSheetCsv } from "./timeReport";
import type { Staff, TimeEntry } from "./types";

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString();

describe("cuadrante", () => {
  it("semana de lunes a domingo", () => {
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // domingo → lunes anterior
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(weekDays("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("horas de cada turno; el de noche acaba al día siguiente y cuenta para su día", () => {
    expect(slotTimes("2026-12-21", "morning")).toEqual({ startsAt: local(2026, 12, 21, 8), endsAt: local(2026, 12, 21, 16) });
    expect(slotTimes("2026-12-21", "afternoon").endsAt).toBe(local(2026, 12, 22, 0));
    const night = slotTimes("2026-12-21", "night");
    expect(night.endsAt).toBe(local(2026, 12, 22, 3));
    expect(slotOf(night.startsAt)).toBe("night");
    expect(shiftDate(local(2026, 12, 22, 1))).toBe("2026-12-21");
  });

  it("tabla persona × día", () => {
    const a = buildRotaShift({ staffId: "s1", date: "2026-12-21", slot: "night" }, "r1");
    const b = buildRotaShift({ staffId: "s1", date: "2026-12-21", slot: "morning" }, "r2");
    const grid = rotaGrid([a, b]);
    expect(grid.get("s1")?.get("2026-12-21")?.map((s) => s.slot)).toEqual(["morning", "night"]);
  });
});

describe("histórico de fichajes", () => {
  const e = (id: string, staffId: string, action: TimeEntry["action"], at: string, correctionReason: string | null = null): TimeEntry => ({ id, staffId, action, at, correctionReason });
  const entries = [
    e("1", "s1", "in", local(2026, 12, 21, 9)),
    e("2", "s1", "pause", local(2026, 12, 21, 13)),
    e("3", "s1", "resume", local(2026, 12, 21, 13, 30)),
    e("4", "s1", "out", local(2026, 12, 21, 17), "Olvidó fichar la salida"),
    e("5", "s2", "in", local(2026, 12, 21, 18)),
  ];

  it("jornadas con pausas, abiertas y motivo de corrección", () => {
    const sessions = buildWorkSessions(entries, Date.parse(local(2026, 12, 21, 20)));
    const s1 = sessions.find((s) => s.staffId === "s1")!;
    expect(s1).toMatchObject({ breakMinutes: 30, workedMinutes: 450, end: local(2026, 12, 21, 17), correctionReason: "Olvidó fichar la salida" });
    const s2 = sessions.find((s) => s.staffId === "s2")!;
    expect(s2).toMatchObject({ end: null, workedMinutes: 120 });
    expect(minutesByStaff(sessions).get("s1")).toBe(450);
  });

  it("CSV para la gestoría", () => {
    const staff: Staff[] = [
      { id: "s1", fullName: "Carlos", role: "waiter", weight: 1, active: true },
      { id: "s2", fullName: "Elena; barra", role: "waiter", weight: 1, active: true },
    ];
    const csv = timeSheetCsv(buildWorkSessions(entries, Date.parse(local(2026, 12, 21, 20))), staff).split("\n");
    expect(csv[0]).toBe("Fecha;Empleado;Entrada;Salida;Pausas (min);Total (h);Corrección");
    expect(csv[1]).toBe("21/12/2026;Carlos;09:00;17:00;30;7,50;Olvidó fichar la salida");
    expect(csv[2]).toBe('21/12/2026;"Elena; barra";18:00;sin salida;0;2,00;');
  });
});
