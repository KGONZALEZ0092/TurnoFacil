import type { IsoDateTime } from "./types";

export type KdsSeverity = "on_time" | "delayed" | "critical";

export const KDS_SEVERITY_LABEL: Record<KdsSeverity, string> = {
  on_time: "EN TIEMPO",
  delayed: "DEMORA",
  critical: "CRÍTICA",
};

/**
 * Semáforo del KDS: DEMORA a partir de `alertMinutes`, CRÍTICA a partir del
 * doble (p. ej. 12 → demora ≥ 12 min, crítica ≥ 24 min).
 */
export function kdsSeverity(sentAt: IsoDateTime, alertMinutes: number, now: number = Date.now()): KdsSeverity {
  const elapsedMin = (now - Date.parse(sentAt)) / 60_000;
  if (elapsedMin >= alertMinutes * 2) return "critical";
  if (elapsedMin >= alertMinutes) return "delayed";
  return "on_time";
}
