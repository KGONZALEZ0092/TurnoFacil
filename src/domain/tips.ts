import type { Cents, Id, Staff, TipAllocation, TipSplitMode } from "./types";

export interface TipCandidate {
  staff: Pick<Staff, "id" | "weight">;
  hoursWorked: number;
}

/**
 * Reparte las propinas del turno entre los empleados que han trabajado.
 *
 * - `hours`: proporcional a las horas fichadas.
 * - `weight`: horas fichadas × peso del empleado (p. ej. 1,1 para encargado).
 * - `equal`: partes iguales entre quienes han fichado.
 *
 * Usa el método del resto mayor: la suma de los repartos coincide siempre
 * con el total, sin céntimos perdidos ni inventados.
 */
export function distributeTips(totalCents: Cents, candidates: readonly TipCandidate[], mode: TipSplitMode): TipAllocation[] {
  const eligible = candidates.filter((c) => c.hoursWorked > 0);
  if (totalCents <= 0 || eligible.length === 0) {
    return candidates.map((c) => ({ staffId: c.staff.id, shareCents: 0 }));
  }

  const weightOf = (c: TipCandidate): number => {
    if (mode === "equal") return 1;
    if (mode === "weight") return c.hoursWorked * Math.max(0, c.staff.weight);
    return c.hoursWorked;
  };
  const weights = eligible.map(weightOf);
  const sumW = weights.reduce((a, b) => a + b, 0);
  if (sumW <= 0) return candidates.map((c) => ({ staffId: c.staff.id, shareCents: 0 }));

  const exact = weights.map((w) => (totalCents * w) / sumW);
  const floors = exact.map(Math.floor);
  let leftover = totalCents - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (leftover <= 0) break;
    floors[i] += 1;
    leftover -= 1;
  }

  const shares = new Map<Id, Cents>(eligible.map((c, i) => [c.staff.id, floors[i]]));
  return candidates.map((c) => ({ staffId: c.staff.id, shareCents: shares.get(c.staff.id) ?? 0 }));
}
