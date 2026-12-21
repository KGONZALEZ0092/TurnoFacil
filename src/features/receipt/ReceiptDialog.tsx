import { useState } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import { RECEIPT_DISCLAIMER, formatEur, receiptDue, type ReceiptData } from "../../domain";

const METHOD_LABEL = { cash: "Efectivo", card: "Tarjeta", mixed: "Mixto" } as const;
type Width = 58 | 80;

function fmtDateTime(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** El ticket en sí: monoespaciado, en blanco y negro, del ancho del papel térmico. */
export function Receipt({ data, width }: { data: ReceiptData; width: Width }) {
  const row = "flex justify-between gap-2";
  return (
    <div
      className={`receipt mx-auto bg-white font-mono leading-snug text-black ${width === 58 ? "receipt-58 w-[58mm] text-[10px]" : "receipt-80 w-[80mm] text-[12px]"} p-[3mm]`}
      data-testid="receipt"
    >
      <p className="text-center text-[1.3em] font-bold">{data.restaurantName}</p>
      <p className="text-center font-bold">{data.kind === "prebill" ? "PRE-CUENTA" : "COPIA DE TICKET"}</p>
      <p className="mt-1 text-center">
        Mesa {data.tableLabel} · {fmtDateTime(data.at)}
      </p>
      {data.waiterName && <p className="text-center">Atendido por: {data.waiterName}</p>}
      {data.reference && <p className="text-center">Ref. {data.reference}</p>}
      <div className="my-2 border-t border-dashed border-black" />
      {data.lines.map((l, i) => (
        <div key={i} className="mb-0.5">
          <div className={row}>
            <span className="min-w-0 break-words">
              {l.qty} × {l.name}
            </span>
            <span className="shrink-0">{formatEur(l.totalCents)}</span>
          </div>
          {l.qty > 1 && <p className="pl-3 text-[0.9em]">{formatEur(l.unitCents)} c/u</p>}
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-black" />
      {!data.payment && (data.discount || data.paidBeforeCents) ? (
        <>
          <div className={row}>
            <span>Consumo</span>
            <span>{formatEur(data.subtotalCents)}</span>
          </div>
          {data.discount && (
            <div className={row}>
              <span>Descuento {data.discount.pct} %</span>
              <span>−{formatEur(data.discount.cents)}</span>
            </div>
          )}
          {!!data.paidBeforeCents && (
            <div className={row}>
              <span>Ya pagado</span>
              <span>−{formatEur(data.paidBeforeCents)}</span>
            </div>
          )}
          <div className={`${row} text-[1.2em] font-bold`}>
            <span>TOTAL</span>
            <span>{formatEur(receiptDue(data))}</span>
          </div>
        </>
      ) : (
        <div className={`${row} font-bold`}>
          <span>{data.payment ? "Consumo" : "TOTAL"}</span>
          <span>{formatEur(data.subtotalCents)}</span>
        </div>
      )}
      {data.payment && (
        <>
          {data.payment.tipCents > 0 && (
            <div className={row}>
              <span>Propina</span>
              <span>{formatEur(data.payment.tipCents)}</span>
            </div>
          )}
          <div className={`${row} text-[1.2em] font-bold`}>
            <span>TOTAL PAGADO</span>
            <span>{formatEur(data.payment.totalCents)}</span>
          </div>
          <div className={row}>
            <span>Forma de pago</span>
            <span>{METHOD_LABEL[data.payment.method]}</span>
          </div>
          {data.payment.method === "mixed" && (
            <>
              <div className={row}>
                <span>· Tarjeta</span>
                <span>{formatEur(data.payment.cardCents)}</span>
              </div>
              <div className={row}>
                <span>· Efectivo</span>
                <span>{formatEur(data.payment.cashCents)}</span>
              </div>
            </>
          )}
        </>
      )}
      <div className="my-2 border-t border-dashed border-black" />
      <p className="text-center text-[0.9em]">{RECEIPT_DISCLAIMER}</p>
      <p className="mt-1 text-center text-[0.9em]">¡Gracias por su visita!</p>
    </div>
  );
}

/**
 * Vista previa e impresión del ticket. Va en un portal sobre <body> para que al imprimir
 * solo salga el ticket (ver `.receipt-print` en index.css).
 */
export function ReceiptDialog({ data, onClose }: { data: ReceiptData; onClose: () => void }) {
  const [width, setWidth] = useState<Width>(() => (Number(localStorage.getItem("tf.receiptWidth")) === 58 ? 58 : 80));
  const choose = (w: Width) => {
    setWidth(w);
    localStorage.setItem("tf.receiptWidth", String(w));
  };
  const btn = (active: boolean) =>
    `min-h-12 rounded-2xl px-4 text-sm font-extrabold ${active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`;

  return createPortal(
    <div
      className={`receipt-print receipt-print-${width} fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 sm:items-center print:static print:block print:bg-white`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[95vh] w-full max-w-md flex-col rounded-t-3xl bg-slate-100 shadow-2xl sm:rounded-3xl print:max-h-none print:rounded-none print:bg-white print:shadow-none"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={data.kind === "prebill" ? "Pre-cuenta" : "Ticket"}
      >
        <div className="flex flex-wrap items-center gap-2 p-4 print:hidden">
          <button type="button" className={btn(width === 80)} onClick={() => choose(80)}>
            80 mm
          </button>
          <button type="button" className={btn(width === 58)} onClick={() => choose(58)}>
            58 mm
          </button>
          <button
            type="button"
            className="ml-auto inline-flex min-h-12 min-w-12 items-center justify-center rounded-2xl bg-white text-slate-700"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 print:overflow-visible print:p-0">
          <div className="rounded-xl shadow print:rounded-none print:shadow-none">
            <Receipt data={data} width={width} />
          </div>
        </div>
        <div className="p-4 print:hidden">
          <button
            type="button"
            className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 text-base font-extrabold text-white hover:bg-emerald-700"
            onClick={() => window.print()}
          >
            <Printer className="h-5 w-5" /> Imprimir
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
