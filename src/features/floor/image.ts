import { BACKGROUND_MAX_BYTES, BACKGROUND_MAX_PX } from "../../domain/floor";

/**
 * Reduce la foto en el navegador antes de guardarla (lado mayor ≤ 1600 px, JPEG): una foto del móvil
 * de 5 MB se queda en unos 200–400 KB y carga rápido en cualquier tablet del local.
 */
export async function shrinkImage(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("Elige una foto (JPG, PNG…)");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, BACKGROUND_MAX_PX / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Este navegador no puede preparar la foto");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  for (const q of [0.82, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
    if (blob && blob.size <= BACKGROUND_MAX_BYTES) return blob;
  }
  throw new Error("La foto es demasiado grande");
}
