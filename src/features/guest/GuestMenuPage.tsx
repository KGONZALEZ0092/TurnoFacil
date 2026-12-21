import { ArrowLeft, BellRing, CheckCircle2, Minus, Plus, Receipt, ShoppingBag, X, XCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GUEST_MAX_LINE_QTY, GUEST_NOTE_MAX, addToCart, validateGuestCart, type GuestCartItem, type GuestMenu, type GuestRequestStatus } from "../../domain/guest";
import { ALLERGENS, MENU_CATEGORIES, modifiersLabel, resolveModifiers, type ModifierPick } from "../../domain/menu";
import { formatEur } from "../../domain/money";
import type { Id, MenuItem } from "../../domain/types";
import type { GuestMenuService } from "../../repositories/GuestMenu";
import { repoErrorMessage } from "../../repositories/react";
import { ModifierPicker } from "../orders/ModifierPicker";

interface SentOrder {
  id: Id;
  status: GuestRequestStatus;
  totalCents: number;
  units: number;
  at: string;
}

const storeKey = (token: string) => `tf.guest.${token}`;
const loadSent = (token: string): SentOrder[] => {
  try {
    return JSON.parse(sessionStorage.getItem(storeKey(token)) ?? "[]") as SentOrder[];
  } catch {
    return [];
  }
};
const opId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

const STATUS_TEXT: Record<GuestRequestStatus, string> = {
  pending: "Esperando a que el camarero lo confirme",
  accepted: "Confirmado: ya está en barra / cocina",
  rejected: "No se ha podido aceptar: pregunta al camarero",
  done: "Atendido",
};

/**
 * Carta QR para el cliente (página pública `/carta?t=…`): ver la carta con precios y alérgenos y,
 * según el local, pedir desde el móvil, llamar al camarero o pedir la cuenta. Sin cuenta ni registro.
 */
export function GuestMenuPage({ service, token, onExit }: { service: GuestMenuService; token: string; onExit?: () => void }) {
  const [menu, setMenu] = useState<GuestMenu | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cart, setCart] = useState<GuestCartItem[]>([]);
  const [note, setNote] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [picking, setPicking] = useState<MenuItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sent, setSent] = useState<SentOrder[]>(() => loadSent(token));
  const [pendingOp, setPendingOp] = useState<string>(opId);

  const say = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 4000);
  }, []);

  useEffect(() => {
    let alive = true;
    service.loadGuestMenu(token).then(
      (m) => alive && setMenu(m),
      (err) => alive && setLoadError(repoErrorMessage(err)),
    );
    return () => {
      alive = false;
    };
  }, [service, token]);

  useEffect(() => {
    sessionStorage.setItem(storeKey(token), JSON.stringify(sent.slice(-10)));
  }, [sent, token]);

  // Mientras haya pedidos sin confirmar, se consulta su estado cada pocos segundos.
  const waiting = sent.filter((s) => s.status === "pending").map((s) => s.id);
  const waitingKey = waiting.join(",");
  useEffect(() => {
    if (!waitingKey) return;
    const tick = async () => {
      try {
        const st = await service.guestRequestStatus(token, waitingKey.split(","));
        setSent((prev) => prev.map((s) => ({ ...s, status: st.find((x) => x.id === s.id)?.status ?? s.status })));
      } catch {
        /* sin red: se reintenta en el siguiente tick */
      }
    };
    const id = window.setInterval(tick, 6000);
    return () => window.clearInterval(id);
  }, [service, token, waitingKey]);

  const canOrder = menu?.mode === "confirm" || menu?.mode === "direct";
  const check = useMemo(() => (menu ? validateGuestCart(cart, menu.items, note) : null), [cart, menu, note]);
  const units = cart.reduce((a, c) => a + c.qty, 0);
  const total = check?.ok ? check.totalCents : 0;

  const add = (item: MenuItem, picks: ModifierPick[] = []) => {
    setCart((c) => addToCart(c, { menuItemId: item.id, qty: 1, modifiers: picks, note: null }));
    say(`Añadido: ${item.name}`);
  };
  const tapItem = (item: MenuItem) => (item.modifierGroups.length > 0 ? setPicking(item) : add(item));
  const setQty = (i: number, qty: number) =>
    setCart((c) => (qty <= 0 ? c.filter((_, j) => j !== i) : c.map((x, j) => (j === i ? { ...x, qty: Math.min(GUEST_MAX_LINE_QTY, qty) } : x))));

  const submit = async () => {
    if (!menu || !check?.ok) return;
    setBusy(true);
    try {
      const r = await service.submitGuestOrder(token, { items: cart, note: note.trim() || null, clientOpId: pendingOp });
      setSent((s) => [...s, { id: r.requestId, status: r.status, totalCents: check.totalCents, units, at: new Date().toISOString() }]);
      setCart([]);
      setNote("");
      setCartOpen(false);
      setPendingOp(opId());
      say(r.status === "accepted" ? "¡Pedido enviado a barra / cocina!" : "¡Pedido enviado! El camarero lo confirmará enseguida.");
    } catch (err) {
      say(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const call = async (kind: "waiter" | "bill") => {
    setBusy(true);
    try {
      await service.callStaff(token, kind);
      say(kind === "bill" ? "Hemos avisado: te traen la cuenta enseguida." : "Hemos avisado al camarero.");
    } catch (err) {
      say(repoErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (id: Id) => menu?.items.find((m) => m.id === id);

  if (loadError) {
    return (
      <Shell onExit={onExit}>
        <div className="mx-auto mt-16 max-w-sm rounded-3xl bg-white p-6 text-center shadow-sm">
          <XCircle className="mx-auto h-12 w-12 text-rose-500" aria-hidden="true" />
          <p className="mt-3 text-lg font-extrabold" role="alert">{loadError}</p>
        </div>
      </Shell>
    );
  }
  if (!menu) {
    return (
      <Shell onExit={onExit}>
        <p className="mt-20 text-center text-lg font-bold text-slate-500">Cargando la carta…</p>
      </Shell>
    );
  }

  const byCat = MENU_CATEGORIES.map((c) => ({ ...c, items: menu.items.filter((i) => i.category === c.id) })).filter((c) => c.items.length > 0);

  return (
    <Shell onExit={onExit}>
      <header className="bg-emerald-700 px-4 pb-4 pt-5 text-white">
        <div className="mx-auto max-w-2xl">
          <p className="text-sm font-bold uppercase tracking-wide text-emerald-100">Carta</p>
          <h1 className="text-3xl font-black leading-tight">{menu.restaurantName}</h1>
          <p className="mt-1 inline-block rounded-full bg-white/20 px-3 py-1 text-base font-extrabold" data-testid="guest-table">Mesa {menu.tableLabel}</p>
          {!canOrder && <p className="mt-3 rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold">Para pedir, llama a tu camarero con el botón de abajo.</p>}
        </div>
      </header>

      <nav aria-label="Categorías" className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl gap-2 overflow-x-auto px-4 py-2">
          {byCat.map((c) => (
            <a key={c.id} href={`#cat-${c.id}`} className="flex min-h-11 shrink-0 items-center rounded-full bg-slate-100 px-4 text-base font-bold">
              {c.label}
            </a>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-2xl px-4 pb-48 pt-2">
        {sent.length > 0 && (
          <section aria-label="Tus pedidos" className="mt-3 space-y-2">
            {sent.slice(-3).map((s) => (
              <div key={s.id} data-testid="guest-sent" className={`flex items-center gap-3 rounded-2xl border-2 px-3 py-2 ${s.status === "accepted" ? "border-emerald-300 bg-emerald-50" : s.status === "rejected" ? "border-rose-300 bg-rose-50" : "border-amber-300 bg-amber-50"}`}>
                {s.status === "accepted" ? <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" /> : s.status === "rejected" ? <XCircle className="h-6 w-6 shrink-0 text-rose-600" aria-hidden="true" /> : <BellRing className="h-6 w-6 shrink-0 text-amber-600" aria-hidden="true" />}
                <div className="min-w-0 flex-1 text-sm">
                  <b>{s.units} {s.units === 1 ? "producto" : "productos"} · {formatEur(s.totalCents)}</b>
                  <div className="font-semibold">{STATUS_TEXT[s.status]}</div>
                </div>
              </div>
            ))}
          </section>
        )}

        {byCat.map((c) => (
          <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-16 pt-5" aria-labelledby={`cat-${c.id}-t`}>
            <h2 id={`cat-${c.id}-t`} className="mb-2 text-xl font-black">{c.label}</h2>
            <ul className="space-y-2">
              {c.items.map((item) => {
                const allergens = ALLERGENS.filter((a) => item.allergens.includes(a.id));
                const inCart = cart.filter((x) => x.menuItemId === item.id).reduce((a, x) => a + x.qty, 0);
                return (
                  <li key={item.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200" data-testid="guest-item">
                    <div className="min-w-0 flex-1">
                      <div className="text-base font-extrabold leading-snug">{item.name}</div>
                      <div className="text-base font-bold text-emerald-700">
                        {formatEur(item.priceCents)}
                        {item.modifierGroups.some((g) => g.options.some((o) => o.priceCents > 0)) && <span className="ml-1 text-sm font-semibold text-slate-500">(extras aparte)</span>}
                      </div>
                      {allergens.length > 0 && (
                        <p className="mt-0.5 text-sm font-semibold text-rose-700">Contiene: {allergens.map((a) => a.label.toLowerCase()).join(", ")}</p>
                      )}
                    </div>
                    {canOrder && (
                      <button
                        type="button"
                        onClick={() => tapItem(item)}
                        aria-label={`Añadir ${item.name}`}
                        className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow active:scale-95"
                      >
                        <Plus className="h-7 w-7" aria-hidden="true" />
                        {inCart > 0 && <span className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-slate-900 px-1 text-xs font-black">{inCart}</span>}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <p className="mt-6 text-center text-sm text-slate-500">
          El pago se hace con el camarero. Si tienes alguna alergia o intolerancia, díselo también al personal.
        </p>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur">
        <div className="mx-auto max-w-2xl space-y-2">
          {canOrder && units > 0 && (
            <button type="button" onClick={() => setCartOpen(true)} className="flex min-h-14 w-full items-center justify-between rounded-2xl bg-emerald-600 px-5 text-lg font-extrabold text-white shadow-lg">
              <span className="flex items-center gap-2"><ShoppingBag className="h-6 w-6" aria-hidden="true" /> Ver mi pedido ({units})</span>
              <span>{formatEur(total)}</span>
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => void call("waiter")} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 border-slate-300 bg-white text-base font-bold disabled:opacity-50">
              <BellRing className="h-5 w-5" aria-hidden="true" /> Llamar al camarero
            </button>
            <button type="button" disabled={busy} onClick={() => void call("bill")} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 border-slate-300 bg-white text-base font-bold disabled:opacity-50">
              <Receipt className="h-5 w-5" aria-hidden="true" /> Pedir la cuenta
            </button>
          </div>
        </div>
      </div>

      {cartOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4" onClick={() => setCartOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Tu pedido" className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-3xl bg-white p-4 shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black">Tu pedido · Mesa {menu.tableLabel}</h2>
              <button type="button" onClick={() => setCartOpen(false)} aria-label="Cerrar" className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-slate-100"><X className="h-6 w-6" /></button>
            </div>
            <ul className="mt-2 min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
              {cart.map((c, i) => {
                const item = nameOf(c.menuItemId);
                if (!item) return null;
                const r = resolveModifiers(item, c.modifiers);
                return (
                  <li key={`${c.menuItemId}-${i}`} className="flex items-center gap-2 py-2" data-testid="guest-cart-line">
                    <div className="min-w-0 flex-1">
                      <div className="font-extrabold">{item.name}</div>
                      {r.ok && r.modifiers.length > 0 && <div className="text-sm text-slate-600">{modifiersLabel(r.modifiers)}</div>}
                      <div className="text-sm font-bold text-emerald-700">{formatEur((r.ok ? r.unitPriceCents : item.priceCents) * c.qty)}</div>
                    </div>
                    <button type="button" onClick={() => setQty(i, c.qty - 1)} aria-label={`Uno menos de ${item.name}`} className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100"><Minus className="h-5 w-5" /></button>
                    <span className="w-7 text-center text-lg font-black">{c.qty}</span>
                    <button type="button" onClick={() => setQty(i, c.qty + 1)} aria-label={`Uno más de ${item.name}`} className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100"><Plus className="h-5 w-5" /></button>
                  </li>
                );
              })}
            </ul>
            <label className="mt-2 block text-sm font-bold">
              Nota para el camarero (opcional)
              <input value={note} maxLength={GUEST_NOTE_MAX} onChange={(e) => setNote(e.target.value)} placeholder="Sin hielo, para compartir…" className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3 text-base" />
            </label>
            {check && !check.ok && cart.length > 0 && <p role="alert" className="mt-2 text-sm font-bold text-rose-700">{check.error}</p>}
            <button type="button" disabled={busy || !check?.ok} onClick={() => void submit()} className="mt-3 min-h-14 w-full rounded-2xl bg-emerald-600 text-lg font-extrabold text-white disabled:opacity-50">
              {busy ? "Enviando…" : `Enviar pedido · ${formatEur(total)}`}
            </button>
            <p className="mt-2 text-center text-xs text-slate-500">
              {menu.mode === "direct" ? "Si tu mesa ya está atendida, el pedido va directo a barra / cocina." : "El camarero confirmará tu pedido antes de prepararlo."} El pago, en la mesa.
            </p>
          </div>
        </div>
      )}

      {picking && (
        <ModifierPicker
          item={picking}
          note={null}
          showCourse={false}
          onCancel={() => setPicking(null)}
          onConfirm={(picks) => {
            add(picking, picks);
            setPicking(null);
          }}
        />
      )}

      {toast && (
        <div role="status" data-testid="guest-toast" className="fixed inset-x-4 top-4 z-[70] mx-auto max-w-md rounded-2xl bg-slate-900 px-4 py-3 text-center text-base font-bold text-white shadow-xl">
          {toast}
        </div>
      )}
    </Shell>
  );
}

function Shell({ children, onExit }: { children: React.ReactNode; onExit?: () => void }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" data-testid="guest-menu">
      {onExit && (
        <div className="flex items-center gap-2 bg-slate-900 px-3 py-2 text-sm font-bold text-white">
          <button type="button" onClick={onExit} className="flex min-h-11 items-center gap-1 rounded-xl bg-white/10 px-3">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver a la app
          </button>
          <span className="text-slate-300">Vista del cliente (demo)</span>
        </div>
      )}
      {children}
    </div>
  );
}
