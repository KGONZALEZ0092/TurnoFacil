import type { Cents } from "./types";

/** 1234 → "12,34 €" */
export const formatEur = (cents: Cents | null | undefined): string =>
  `${((cents || 0) / 100).toFixed(2).replace(".", ",")} €`;

/** "12,5" | "12.50" → 1250. Entradas inválidas o negativas → 0. */
export const parseEurToCents = (raw: unknown): Cents => {
  const parsed = Number(String(raw ?? "").replace(",", ".").trim());
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
};
