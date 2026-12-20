import { BookOpen, ChefHat, LayoutGrid, Printer, ReceiptText, Smartphone, Users, Wallet } from "lucide-react";

const GUIDE = [
  { Icon: LayoutGrid, title: "Plano", text: "Tus mesas por zonas. En «Editar» las mueves, cambias forma y sillas; en «Servicio» se toman las comandas." },
  { Icon: ChefHat, title: "Comandas / KDS", text: "Lo que se pide sale al momento en la pantalla de cocina y barra, con aviso si algo tarda." },
  { Icon: Wallet, title: "Caja", text: "Efectivo, tarjeta y propinas del turno. Al cerrar, reparte las propinas y exporta un CSV." },
  { Icon: Users, title: "Equipo", text: "Altas con PIN, fichajes, cuadrante y los QR de cada dispositivo." },
  { Icon: BookOpen, title: "Carta", text: "Hemos puesto productos de ejemplo: cambia nombres y precios antes de abrir." },
  { Icon: Smartphone, title: "Sin comprar nada", text: "Funciona en los móviles, tablets o portátiles que ya tenéis, con el navegador." },
];

/** Pantalla tras el alta: primeros pasos, qué hace cada vista y la hoja de QR para imprimir. */
export function WelcomeGuide({
  restaurantName,
  ownerName,
  onPrintSheet,
  onEnter,
}: {
  restaurantName: string;
  ownerName: string;
  onPrintSheet: () => void;
  onEnter: () => void;
}) {
  return (
    <div className="w-full max-w-3xl space-y-5 rounded-3xl bg-white p-6 shadow-xl dark:bg-slate-900" aria-label="Bienvenida">
      <div className="text-center">
        <p className="text-sm font-bold text-emerald-600">Local activado</p>
        <h1 className="text-2xl font-extrabold">¡Bienvenido/a a TurnoFácil, {ownerName.trim()}!</h1>
        <p className="text-sm text-slate-500">{restaurantName} ya está listo. Tres pasos antes del primer servicio:</p>
      </div>

      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          ["Imprime la hoja de QR", "Pega el de Sala en la barra y el de Cocina en la cocina. El de Gerente, guárdalo en la oficina."],
          ["Repasa la carta y el plano", "Pon tus productos, precios y mesas (Carta y Plano → Editar)."],
          ["Da de alta a tu equipo", "En Equipo, cada persona con su PIN de 4 dígitos para fichar y cobrar."],
        ].map(([title, text], i) => (
          <li key={title} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-sm font-black text-white">{i + 1}</div>
            <div className="mt-2 text-sm font-extrabold">{title}</div>
            <p className="text-xs text-slate-600 dark:text-slate-300">{text}</p>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={onPrintSheet}
          className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-extrabold text-white dark:bg-emerald-500 dark:text-slate-950"
        >
          <Printer className="h-4 w-4" /> Ver e imprimir la hoja de QR
        </button>
        <button
          type="button"
          onClick={onEnter}
          className="min-h-[52px] flex-1 rounded-xl bg-emerald-600 text-sm font-extrabold text-white hover:bg-emerald-700"
        >
          Entrar como gerente
        </button>
      </div>

      <details className="rounded-2xl bg-slate-50 p-4 text-sm dark:bg-slate-800/60">
        <summary className="cursor-pointer font-extrabold">Guía rápida: qué hace cada pantalla</summary>
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {GUIDE.map(({ Icon, title, text }) => (
            <li key={title} className="flex gap-2.5">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <div className="text-xs font-extrabold">{title}</div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </details>

      <p className="flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
        <ReceiptText className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          <strong>No es software fiscal.</strong> La pre-cuenta es un comprobante interno. Tus facturas legales (Veri*factu / TicketBAI) se
          siguen haciendo con tu sistema de siempre.
        </span>
      </p>
    </div>
  );
}
