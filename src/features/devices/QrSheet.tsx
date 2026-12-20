import { ArrowLeft, Printer, Scissors } from "lucide-react";
import { QrCode } from "../../components/QrCode";
import type { CreatedDeviceLink, DeviceRole, Restaurant } from "../../domain";
import { useRepoQuery } from "../../repositories/react";

const BLOCKS: Record<DeviceRole, { title: string; where: string; steps: string[] }> = {
  waiter: {
    title: "Sala · camareros",
    where: "Pégalo en la barra o en el office.",
    steps: ["Abre la cámara del móvil y escanea.", "Ponle nombre al móvil y pulsa «Vincular».", "Cada camarero entra con su PIN."],
  },
  kitchen: {
    title: "Cocina / Barra",
    where: "Pégalo junto a la tablet o pantalla de cocina.",
    steps: ["Escanéalo desde la tablet o el móvil de cocina.", "Verás las comandas en pantalla grande.", "Pulsa «Lista» cuando salga cada pedido."],
  },
  manager: {
    title: "Gerente",
    where: "NO lo pegues a la vista: guárdalo en la oficina.",
    steps: [
      "Al escanearlo, llega un código al email del dueño (o lo aprueba otro gerente).",
      "Después se entra siempre con el PIN de gerente.",
      "Si alguien le hace una foto, no basta para entrar.",
    ],
  },
};

/** Hoja A4 imprimible con los 3 QR impresos del local (vista limpia: solo la hoja se imprime). */
export function QrSheet({ onClose }: { onClose: () => void }) {
  const { data: restaurant } = useRepoQuery(["restaurant"], (r) => r.getRestaurant(), null as Restaurant | null);
  const { data: links, loading } = useRepoQuery(
    ["devices"],
    async (r) => ({
      waiter: await r.getPrintedLink("waiter"),
      kitchen: await r.getPrintedLink("kitchen"),
      manager: await r.getPrintedLink("manager"),
    }),
    { waiter: null, kitchen: null, manager: null } as Record<DeviceRole, CreatedDeviceLink | null>,
  );
  const today = new Date().toLocaleDateString("es-ES", { day: "2-digit", month: "long", year: "numeric" });

  const block = (role: DeviceRole, size: number) => {
    const info = BLOCKS[role];
    const link = links[role];
    return (
      <section aria-label={`QR ${info.title}`} className="flex break-inside-avoid gap-5 rounded-2xl border-2 border-slate-900 p-4">
        {link ? (
          <QrCode value={link.url} size={size} title={`QR ${info.title}`} />
        ) : (
          <div style={{ width: size, height: size }} className="flex items-center justify-center rounded-xl border-2 border-dashed p-3 text-center text-xs">
            {loading ? "Cargando…" : "Crea este QR en Equipo"}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{restaurant?.name ?? ""}</div>
          <h2 className="text-2xl font-black">{info.title}</h2>
          <p className={`mt-1 text-sm font-extrabold ${role === "manager" ? "text-rose-700" : ""}`}>{info.where}</p>
          <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm">
            {info.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {link && <p className="mt-2 break-all font-mono text-[10px] text-slate-500">{link.url}</p>}
        </div>
      </section>
    );
  };

  return (
    <div className="min-h-screen bg-slate-200 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 px-4 print:hidden">
        <button type="button" onClick={onClose} className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold">
          <ArrowLeft className="h-4 w-4" /> Volver
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-extrabold text-white"
        >
          <Printer className="h-4 w-4" /> Imprimir
        </button>
      </div>

      <article
        aria-label="Hoja de QR"
        className="qr-sheet mx-auto max-w-[210mm] space-y-4 bg-white p-[12mm] text-slate-900 shadow-xl print:max-w-none print:p-0 print:shadow-none"
      >
        <header className="flex items-end justify-between border-b-2 border-slate-900 pb-2">
          <div>
            <h1 className="text-3xl font-black">{restaurant?.name ?? ""}</h1>
            <p className="text-sm">Hoja de QR de TurnoFácil · {today}</p>
          </div>
          <p className="max-w-[45%] text-right text-[11px] text-slate-600">
            Cada QR une un móvil o tablet al local con su rol. Si se pierde o se filtra, renuévalo en Equipo y vuelve a imprimir esta hoja.
          </p>
        </header>

        {block("waiter", 190)}
        {block("kitchen", 190)}

        <div className="flex items-center gap-2 py-1 text-xs font-bold text-slate-500" aria-hidden="true">
          <Scissors className="h-4 w-4" />
          <div className="flex-1 border-t-2 border-dashed border-slate-400" />
          Recorta y guarda esta parte en la oficina
          <div className="flex-1 border-t-2 border-dashed border-slate-400" />
        </div>

        {block("manager", 150)}

        <footer className="border-t border-slate-300 pt-2 text-[10px] text-slate-500">
          TurnoFácil no es software fiscal: la pre-cuenta es un comprobante interno y no sustituye a la factura legal (Veri*factu / TicketBAI).
        </footer>
      </article>
    </div>
  );
}
