import { describe, expect, it } from "vitest";
import { workedHoursByStaff } from "../../domain/timeTracking";
import { lineStatusOf, sessionsToTimeEntries, toDeviceLink, toTicket, type TimeSessionRow } from "./mappers";

const T = (hhmm: string) => `2026-12-20T${hhmm}:00.000Z`;

describe("mappers del esquema real", () => {
  it("estado de línea: sin sent_at es borrador; 'ready' es lista; el resto, enviada", () => {
    expect(lineStatusOf({ sent_at: null, status: "pending" })).toBe("draft");
    expect(lineStatusOf({ sent_at: T("10:00"), status: "pending" })).toBe("sent");
    expect(lineStatusOf({ sent_at: T("10:00"), status: "ready" })).toBe("ready");
  });

  it("comanda: notas vacías como null y último envío calculado de las líneas", () => {
    const line = (id: string, sent: string | null, created: string) => ({
      id, order_id: "o1", menu_item_id: null, title: "Caña", unit_price_cents: 260, qty: 1,
      station: "bar" as const, notes: "", status: "pending", sent_at: sent, ready_at: null, created_at: created,
    });
    const t = toTicket({
      id: "o1", table_id: "m1", opened_by_staff_id: "s1", opened_at: T("09:59"),
      order_items: [line("b", null, T("10:05")), line("a", T("10:02"), T("10:00"))],
    });
    expect(t.lines.map((l) => l.id)).toEqual(["a", "b"]);
    expect(t.lines[0].note).toBeNull();
    expect(t.lastSentAt).toBe(T("10:02"));
    expect(t.waiterStaffId).toBe("s1");
  });

  it("los QR impresos (expires_at = infinity) no caducan", () => {
    const l = toDeviceLink({
      id: "l", label: "QR Sala", role: "waiter", kind: "printed", expires_at: "infinity",
      revoked_at: null, used_at: null, created_at: T("08:00"),
    });
    expect(l.expiresAt).toBeNull();
  });

  describe("sesiones de fichaje → eventos", () => {
    const base: TimeSessionRow = {
      id: "e1", staff_id: "s1", clock_in: T("08:00"), clock_out: T("16:00"), break_minutes: 30, paused_at: null,
    };

    it("con pausas detalladas", () => {
      const events = sessionsToTimeEntries([
        { ...base, time_entry_breaks: [{ id: "b1", started_at: T("12:00"), ended_at: T("12:30") }] },
      ]);
      expect(events.map((e) => `${e.action}@${e.at.slice(11, 16)}`)).toEqual(["in@08:00", "pause@12:00", "resume@12:30", "out@16:00"]);
      expect(workedHoursByStaff(events, T("00:00"), T("23:59")).get("s1")).toBeCloseTo(7.5);
    });

    it("salida estando en pausa: no hay «reanudar»", () => {
      const events = sessionsToTimeEntries([
        { ...base, time_entry_breaks: [{ id: "b1", started_at: T("15:30"), ended_at: T("16:00") }] },
      ]);
      expect(events.map((e) => e.action)).toEqual(["in", "pause", "out"]);
      expect(workedHoursByStaff(events, T("00:00"), T("23:59")).get("s1")).toBeCloseTo(7.5);
    });

    it("sesiones antiguas con minutos de pausa sin detalle cuadran las horas", () => {
      const events = sessionsToTimeEntries([{ ...base, time_entry_breaks: [] }]);
      expect(workedHoursByStaff(events, T("00:00"), T("23:59")).get("s1")).toBeCloseTo(7.5, 1);
    });

    it("sesión abierta en pausa y motivo de la última corrección", () => {
      const events = sessionsToTimeEntries([
        {
          ...base, clock_out: null, break_minutes: 0, paused_at: T("11:00"),
          time_entry_breaks: [{ id: "b1", started_at: T("11:00"), ended_at: null }],
          time_entry_corrections: [
            { reason: "Olvidó fichar", created_at: T("09:00") },
            { reason: "Hora de entrada corregida", created_at: T("10:00") },
          ],
        },
      ]);
      expect(events.map((e) => e.action)).toEqual(["in", "pause"]);
      expect(events[0].correctionReason).toBe("Hora de entrada corregida");
    });
  });
});
