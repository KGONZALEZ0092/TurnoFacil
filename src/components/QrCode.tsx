import { useMemo } from "react";
import QRCode from "qrcode";

/** QR real y escaneable, dibujado como SVG (nítido al imprimir). */
export function QrCode({ value, size = 160, title }: { value: string; size?: number; title?: string }) {
  const { cells, path } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    let d = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.modules.get(r, c)) d += `M${c} ${r}h1v1h-1z`;
      }
    }
    return { cells: n, path: d };
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`-2 -2 ${cells + 4} ${cells + 4}`}
      role="img"
      aria-label={title ?? "Código QR"}
      shapeRendering="crispEdges"
      className="rounded-xl border border-slate-200 bg-white"
    >
      <rect x={-2} y={-2} width={cells + 4} height={cells + 4} fill="#fff" />
      <path d={path} fill="#0f172a" />
    </svg>
  );
}
