import { ArrowLeft, Eye, Printer, RefreshCw } from "lucide-react";
import { useState } from "react";
import { QrCode } from "../../components/QrCode";
import { GUEST_MODES, type TableMenuLink } from "../../domain/guest";
import type { FloorElement, Restaurant, Zone } from "../../domain/types";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";

/**
 * QR de la carta por mesa (solo gerente): hoja A4 para imprimir y pegar en cada mesa, renovar el QR
 * de una mesa (el papel viejo deja de servir) y probar la carta como la verá el cliente.
 */
export function TableQrSheet({
  onClose,
  onPreview,
  onToast,
}: {
  onClose: () => void;
  /** Abrir la carta como cliente (en demo, dentro de la app). Sin esto se abre el enlace en otra pestaña. */
  onPreview?: (token: string) => void;
  onToast: (msg: string) => void;
}) {
  const repo = useRepository();
  const { data: restaurant } = useRepoQuery(["restaurant"], (r) => r.getRestaurant(), null as Restaurant | null);
  const { data: zones } = useRepoQuery(["floor"], (r) => r.listZones(), [] as Zone[]);
  const { data: tables } = useRepoQuery(["floor"], (r) => r.listFloorElements(), [] as FloorElement[]);
  const { data: links, loading, reload } = useRepoQuery(["floor"], (r) => r.listTableMenuLinks(), [] as TableMenuLink[]);
  const [renewing, setRenewing] = useState<string | null>(null);

  const mode = GUEST_MODES.find((m) => m.id === restaurant?.guestOrdering);
  const rows = links
    .map((l) => ({ link: l, table: tables.find((t) => t.id === l.tableId) }))
    .filter((x): x is { link: TableMenuLink; table: FloorElement } => !!x.table)
    .sort((a, b) => {
      const za = zones.findIndex((z) => z.id === a.table.zoneId);
      const zb = zones.findIndex((z) => z.id === b.table.zoneId);
      return za - zb || a.table.label.localeCompare(b.table.label, "es", { numeric: true });
    });

  const renew = async (t: FloorElement) => {
    if (!window.confirm(`¿QR nuevo para la mesa ${t.label}? El que está impreso dejará de funcionar.`)) return;
    setRenewing(t.id);
    try {
      await repo.renewTableMenuLink(t.id);
      reload();
      onToast(`QR nuevo para ${t.label}: imprímelo y cámbialo en la mesa`);
    } catch (err) {
      onToast(repoErrorMessage(err));
    } finally {
      setRenewing(null);
    }
  };

  const preview = (l: TableMenuLink) => (onPreview ? onPreview(l.token) : window.open(l.url, "_blank", "noopener"));

  return (
    <div className="min-h-screen bg-slate-200 py-6 text-slate-900 print:bg-white print:py-0">
      <div className="mx-auto mb-4 max-w-[210mm] space-y-3 px-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={onClose} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold">
            <ArrowLeft className="h-4 w-4" /> Volver
          </button>
          <button type="button" onClick={() => window.print()} disabled={rows.length === 0} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-extrabold text-white disabled:opacity-50">
            <Printer className="h-4 w-4" /> Imprimir QR de mesas
          </button>
        </div>
        <div className="rounded-2xl bg-white p-4 text-sm">
          <p>
            <b>Carta QR:</b> {mode ? `${mode.label}. ${mode.hint}` : "…"} Se cambia en <b>Ajustes</b>.
          </p>
          {restaurant?.guestOrdering === "off" && <p className="mt-1 font-bold text-rose-700">Está desactivada: los QR no mostrarán nada hasta que la actives.</p>}
        </div>
        <ul className="grid gap-2 sm:grid-cols-2" aria-label="QR por mesa">
          {rows.map(({ link, table }) => (
            <li key={table.id} className="flex items-center justify-between gap-2 rounded-2xl bg-white p-3">
              <span className="text-lg font-black">{table.label}</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => preview(link)} aria-label={`Probar la carta de ${table.label}`} className="inline-flex min-h-12 items-center gap-1 rounded-xl border border-slate-300 px-3 text-sm font-bold">
                  <Eye className="h-4 w-4" /> Probar
                </button>
                <button type="button" disabled={renewing === table.id} onClick={() => void renew(table)} aria-label={`Renovar QR de ${table.label}`} className="inline-flex min-h-12 items-center gap-1 rounded-xl border border-slate-300 px-3 text-sm font-bold disabled:opacity-50">
                  <RefreshCw className="h-4 w-4" /> Renovar
                </button>
              </span>
            </li>
          ))}
        </ul>
        {loading && rows.length === 0 && <p className="text-center font-bold">Cargando…</p>}
      </div>

      <article aria-label="Hoja de QR de mesas" className="mx-auto grid max-w-[210mm] grid-cols-2 gap-[6mm] bg-white p-[10mm] shadow-xl print:max-w-none print:p-0 print:shadow-none">
        {rows.map(({ link, table }) => (
          <section key={table.id} className="flex break-inside-avoid flex-col items-center rounded-2xl border-2 border-dashed border-slate-400 p-4 text-center">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{restaurant?.name ?? ""}</div>
            <div className="text-3xl font-black">Mesa {table.label}</div>
            <div className="my-2">
              <QrCode value={link.url} size={170} title={`Carta de la mesa ${table.label}`} />
            </div>
            <div className="text-lg font-extrabold">Escanea para ver la carta</div>
            <div className="text-sm">
              {restaurant?.guestOrdering === "confirm" || restaurant?.guestOrdering === "direct" ? "y pedir desde tu móvil" : "y llamar al camarero"}
            </div>
          </section>
        ))}
      </article>
    </div>
  );
}
