import { beforeEach, describe, expect, it } from "vitest";
import { duplicateElement, nextLabel, normalizeElement, validateZoneBackground } from "../../domain/floor";
import type { FloorElement } from "../../domain/types";
import { DemoMemoryRepository } from "./DemoMemoryRepository";
import { createDemoState } from "./seed";

const NOW = Date.parse("2026-12-20T19:00:00Z");
const png = (bytes = 64) => new Blob([new Uint8Array(bytes)], { type: "image/png" });

describe("editor del plano: colores, duplicar y foto de fondo", () => {
  let repo: DemoMemoryRepository;
  beforeEach(() => {
    repo = new DemoMemoryRepository({ state: createDemoState(NOW), now: () => NOW });
  });

  it("solo acepta colores conocidos", () => {
    const base = { id: "x", zoneId: "z", label: "M1", shape: "square", style: "standard", seats: 4, xPct: 10, yPct: 10, wPct: 10, hPct: 10, rotationDeg: 0, status: "free" } as FloorElement;
    expect(normalizeElement({ ...base, style: "terracotta" }).style).toBe("terracotta");
    expect(normalizeElement({ ...base, style: "fucsia" as FloorElement["style"] }).style).toBe("standard");
  });

  it("duplicar coloca la copia al lado, libre y dentro del lienzo", () => {
    const el = { id: "a", zoneId: "z", label: "M3", shape: "square", style: "blue", seats: 4, xPct: 80, yPct: 10, wPct: 15, hPct: 15, rotationDeg: 30, status: "occupied" } as FloorElement;
    const copy = duplicateElement(el, "b", "M6");
    expect(copy).toMatchObject({ id: "b", label: "M6", status: "free", style: "blue", rotationDeg: 30, wPct: 15 });
    expect(copy.xPct + copy.wPct).toBeLessThanOrEqual(100);
    expect(copy.xPct).not.toBe(el.xPct);
  });

  it("propone el siguiente nombre libre", () => {
    expect(nextLabel("M3", ["M1", "M3", "M5"])).toBe("M6");
    expect(nextLabel("T1", ["M9", "T1"])).toBe("T2");
    expect(nextLabel("Barra", ["Barra", "Barra 2"])).toBe("Barra 3");
  });

  it("valida la foto y la transparencia", () => {
    expect(validateZoneBackground({ image: { type: "image/gif", size: 10 } })).toMatch(/JPG|PNG|WebP/i);
    expect(validateZoneBackground({ image: { type: "image/jpeg", size: 3_000_000 } })).not.toBeNull();
    expect(validateZoneBackground({ opacity: 5 })).not.toBeNull();
    expect(validateZoneBackground({ image: { type: "image/webp", size: 1000 }, opacity: 40 })).toBeNull();
  });

  it("pone, ajusta y quita la foto de fondo de una zona", async () => {
    const [zone] = await repo.listZones();
    let changed = 0;
    repo.subscribe((e) => e === "floor" && changed++);

    const withPhoto = await repo.setZoneBackground(zone.id, { image: png() });
    expect(withPhoto.backgroundUrl).toMatch(/^data:image\/png;base64,/);
    expect(withPhoto.backgroundOpacity).toBe(60);

    await repo.setZoneBackground(zone.id, { opacity: 35 });
    expect((await repo.listZones())[0]).toMatchObject({ backgroundOpacity: 35, backgroundUrl: withPhoto.backgroundUrl });

    await expect(repo.setZoneBackground(zone.id, { image: new Blob(["x"], { type: "text/plain" }) })).rejects.toMatchObject({ code: "invalid" });
    await repo.setZoneBackground(zone.id, { image: null });
    expect((await repo.listZones())[0].backgroundUrl).toBeNull();
    expect(changed).toBe(3);
    await expect(repo.setZoneBackground("nope", { opacity: 50 })).rejects.toMatchObject({ code: "not_found" });
  });
});
