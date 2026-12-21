import React, { useState, useMemo, useEffect, useCallback, useRef, memo } from "react";
import {
  computeSettlement,
  formatEur as fmtEur,
  isStructuralShape,
  kdsSeverity,
  duplicateElement,
  nextLabel,
  normalizeElement,
  parseEurToCents,
  snapPct,
  summarizePayments,
  QUICK_NOTES,
} from "./domain";
import { repoErrorMessage, useGuestMenu, useRepoQuery, useRepository } from "./repositories/react";
import { MenuEditor } from "./features/menu/MenuEditor";
import { DeviceAccessPanel } from "./features/devices/DeviceAccessPanel";
import { QrSheet } from "./features/devices/QrSheet";
import { OnboardingForm } from "./features/onboarding/OnboardingForm";
import { WelcomeGuide } from "./features/onboarding/WelcomeGuide";
import { ElementStylePanel } from "./features/floor/ElementStylePanel";
import { ZoneBackgroundControls } from "./features/floor/ZoneBackgroundControls";
import { STYLE_SWATCH, styleFill } from "./features/floor/palette";
import { InstallAppButton } from "./features/pwa/InstallAppButton";
import { OfflineStatusBar } from "./features/offline/OfflineStatusBar";
import { TeamPanel } from "./features/team/TeamPanel";
import { KioskScreen } from "./features/team/KioskScreen";
import { ClockButton } from "./features/team/ClockButton";
import { OrderHistory } from "./features/orders/OrderHistory";
import { SettingsPanel } from "./features/settings/SettingsPanel";
import { ReceiptDialog } from "./features/receipt/ReceiptDialog";
import { ModifierPicker } from "./features/orders/ModifierPicker";
import { TicketLines } from "./features/orders/TicketLines";
import { SplitBill, rememberSharePaid } from "./features/orders/SplitBill";
import { AllergenChips } from "./features/orders/AllergenChips";
import { PickupBar } from "./features/orders/PickupBar";
import { GuestRequestsBar } from "./features/guest/GuestRequestsBar";
import { GuestMenuPage } from "./features/guest/GuestMenuPage";
import { TableQrSheet } from "./features/guest/TableQrSheet";
import { StatsPanel } from "./features/stats/StatsPanel";
import { ReservationsPanel } from "./features/reservations/ReservationsPanel";
import { nextBookingByTable } from "./domain/reservations";
import { isHeld, isOnKds, kitchenStartedAt, planCheckout, ticketTotals } from "./domain/order";
import { modifiersLabel } from "./domain/menu";
import { buildReceipt } from "./domain";
import { DEMO_RESTAURANT_ID } from "./repositories/demo/seed";
import {
  LayoutGrid,
  ClipboardList,
  Wallet,
  Users,
  Sun,
  Moon,
  Plus,
  Minus,
  Trash2,
  X,
  Check,
  KeyRound,
  LogOut,
  RotateCcw,
  Undo2,
  QrCode,
  BatteryFull,
  BatteryMedium,
  BatteryLow,
  BatteryCharging,
  Wifi,
  Clock,
  Volume2,
  VolumeX,
  Download,
  CreditCard,
  Banknote,
  Link2,
  UtensilsCrossed,
  ChefHat,
  ShieldCheck,
  Sparkles,
  Copy,
  Smartphone,
  SlidersHorizontal,
  Armchair,
  Save,
  RotateCw,
  BookOpen,
  Settings,
  ReceiptEuro,
  BarChart3,
  CalendarDays,
  Mail,
  Store,
} from "lucide-react";

const SHAPE_OPTIONS = [
  { id: "square", label: "Cuadrada", defaultSeats: 4, defaultW: 16, defaultH: 18 },
  { id: "rect", label: "Rectangular", defaultSeats: 6, defaultW: 22, defaultH: 17 },
  { id: "circle", label: "Redonda", defaultSeats: 4, defaultW: 16, defaultH: 20 },
  { id: "bar", label: "Barra", defaultSeats: 5, defaultW: 28, defaultH: 11 },
  { id: "wall", label: "Pared", defaultSeats: 0, defaultW: 36, defaultH: 4 },
  { id: "column", label: "Columna", defaultSeats: 0, defaultW: 8, defaultH: 11 },
];

const SIZE_PRESETS = [
  { id: "sm", label: "Pequeña", wPct: 12, hPct: 15 },
  { id: "md", label: "Media", wPct: 17, hPct: 19 },
  { id: "lg", label: "Grande", wPct: 25, hPct: 22 },
];

const STATUS_META = {
  free: { label: "Libre", bg: "bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-700 dark:text-emerald-200" },
  occupied: { label: "Ocupada", bg: "bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/40 dark:border-amber-700 dark:text-amber-200" },
  bill_requested: { label: "Cuenta", bg: "bg-indigo-50 border-indigo-400 text-indigo-900 dark:bg-indigo-950/50 dark:border-indigo-700 dark:text-indigo-200" },
  cleaning: { label: "Limpieza", bg: "bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/40 dark:border-rose-700 dark:text-rose-200" },
};

/** Ruta dentro de la app, sin la base de despliegue (p. ej. /TurnoFacil/vincular → /vincular). */
function appPath(pathname) {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, "");
  const rest = base && pathname.startsWith(base) ? pathname.slice(base.length) : pathname;
  return "/" + rest.replace(/^\/+|\/+$/g, "");
}

function TurnoFacilLogo({ size = 32, className = "" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-label="TurnoFácil logo"
    >
      <rect width="64" height="64" rx="16" fill="#10B981" />
      {/* Sillas */}
      <rect x="13" y="13" width="9" height="9" rx="3" fill="#FFFFFF" opacity="0.95" transform="rotate(-45 17.5 17.5)" />
      <rect x="42" y="13" width="9" height="9" rx="3" fill="#FFFFFF" opacity="0.95" transform="rotate(45 46.5 17.5)" />
      <rect x="13" y="42" width="9" height="9" rx="3" fill="#FFFFFF" opacity="0.95" transform="rotate(45 17.5 46.5)" />
      {/* Mesa redonda */}
      <circle cx="31" cy="31" r="14" fill="#FFFFFF" />
      {/* Comanda con check */}
      <rect x="37" y="34" width="16" height="20" rx="3" fill="#065F46" />
      <rect x="38.5" y="35.5" width="13" height="17" rx="2" fill="#FFFFFF" />
      <line x1="41.5" y1="40" x2="48.5" y2="40" stroke="#10B981" strokeWidth="2" strokeLinecap="round" />
      <line x1="41.5" y1="44" x2="46.5" y2="44" stroke="#10B981" strokeWidth="2" strokeLinecap="round" />
      <circle cx="51" cy="51" r="7" fill="#10B981" stroke="#FFFFFF" strokeWidth="2" />
      <path d="M48 51l2 2 4-4" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ElapsedBadge = memo(({ sentAt, warnMinutes }) => {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!sentAt) return;
    const id = setInterval(() => setTick((t) => (t + 1) % 100000), 30000);
    return () => clearInterval(id);
  }, [sentAt]);
  if (!sentAt) return null;
  const mins = Math.max(0, Math.floor((Date.now() - new Date(sentAt).getTime()) / 60000));
  const severity = kdsSeverity(sentAt, warnMinutes);
  const cls =
    severity === "critical"
      ? "bg-rose-600 text-white"
      : severity === "delayed"
        ? "bg-amber-500 text-slate-950"
        : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300";
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-black ${cls}`}>
      <Clock className="h-3 w-3" /> {mins}m
    </span>
  );
});

const SeatRing = memo(({ seats, shape, visible }) => {
  if (!visible || !seats || seats <= 0 || isStructuralShape(shape)) return null;
  const count = Math.min(20, Math.max(0, seats));

  if (shape === "circle") {
    return (
      <div className="pointer-events-none absolute inset-0">
        {Array.from({ length: count }).map((_, i) => {
          const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
          const left = 50 + Math.cos(angle) * 58;
          const top = 50 + Math.sin(angle) * 58;
          return (
            <span
              key={i}
              style={{ left: `${left}%`, top: `${top}%`, transform: "translate(-50%, -50%)" }}
              className="absolute h-2.5 w-2.5 rounded-full border border-slate-500/70 bg-white shadow-xs dark:border-slate-300/70 dark:bg-slate-800"
            />
          );
        })}
      </div>
    );
  }

  if (shape === "bar") {
    return (
      <div className="pointer-events-none absolute -top-2.5 left-2 right-2 flex items-center justify-around">
        {Array.from({ length: count }).map((_, i) => (
          <span
            key={i}
            className="h-2.5 w-3.5 rounded-t-md border border-amber-800/60 bg-amber-50 shadow-xs dark:border-amber-300/70 dark:bg-amber-900"
          />
        ))}
      </div>
    );
  }

  // Distribución proporcional en los 4 lados (lados largos primero) para square / rect
  const topSeats = Math.ceil(count / 4);
  const bottomSeats = Math.floor(count / 4);
  const rem = count - topSeats - bottomSeats;
  const leftSeats = Math.ceil(rem / 2);
  const rightSeats = Math.floor(rem / 2);

  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute -top-2 left-2 right-2 flex justify-around">
        {Array.from({ length: topSeats }).map((_, i) => (
          <span key={`t-${i}`} className="h-2 w-4 rounded-t-sm border border-slate-500/60 bg-white dark:bg-slate-800" />
        ))}
      </div>
      <div className="absolute -bottom-2 left-2 right-2 flex justify-around">
        {Array.from({ length: bottomSeats }).map((_, i) => (
          <span key={`b-${i}`} className="h-2 w-4 rounded-b-sm border border-slate-500/60 bg-white dark:bg-slate-800" />
        ))}
      </div>
      <div className="absolute bottom-2 top-2 -left-2 flex flex-col justify-around">
        {Array.from({ length: leftSeats }).map((_, i) => (
          <span key={`l-${i}`} className="h-4 w-2 rounded-l-sm border border-slate-500/60 bg-white dark:bg-slate-800" />
        ))}
      </div>
      <div className="absolute bottom-2 top-2 -right-2 flex flex-col justify-around">
        {Array.from({ length: rightSeats }).map((_, i) => (
          <span key={`r-${i}`} className="h-4 w-2 rounded-r-sm border border-slate-500/60 bg-white dark:bg-slate-800" />
        ))}
      </div>
    </div>
  );
});

/**
 * @param {{ production?: { owner: boolean; device: { deviceId: string; role: "waiter" | "kitchen" | "manager"; label: string } | null; onSignOut: () => void } | null }} [props]
 *   En producción (Supabase): quién ha abierto la app. Sin `production`, es la demo.
 */
export default function App({ production = null } = {}) {
  const repo = useRepository();

  // Tema oscuro/claro persistido
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem("tf_theme") === "dark";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("tf_theme", darkMode ? "dark" : "light");
    } catch {}
  }, [darkMode]);

  // ── Datos del repositorio (se recargan solos al cambiar) ──────────────────
  const { data: restaurant } = useRepoQuery(["restaurant"], (r) => r.getRestaurant(), null);
  const { data: zones } = useRepoQuery(["floor"], (r) => r.listZones(), []);
  const { data: repoTables } = useRepoQuery(["floor"], (r) => r.listFloorElements(), []);
  const { data: upcomingReservations } = useRepoQuery(
    ["reservations"],
    (r) => r.listReservations({ from: new Date(Date.now() - 3 * 3600_000).toISOString(), to: new Date(Date.now() + 3 * 3600_000).toISOString() }),
    [],
  );
  const bookingByTable = useMemo(() => nextBookingByTable(upcomingReservations), [upcomingReservations]);
  const { data: tableGroupsRaw } = useRepoQuery(["groups"], (r) => r.listTableGroups(), []);
  const { data: menuItems } = useRepoQuery(["menu"], (r) => r.listMenuItems(), []);
  const { data: openTickets } = useRepoQuery(["tickets"], (r) => r.listOpenTickets(), []);
  const { data: guestRequests } = useRepoQuery(["guest_requests"], (r) => r.listGuestRequests(), []);
  const guestMenu = useGuestMenu();
  const [showTableQr, setShowTableQr] = useState(false);
  const [guestPreviewToken, setGuestPreviewToken] = useState(null);
  const { data: payments } = useRepoQuery(["payments", "shift"], (r) => r.listShiftPayments(), []);
  const { data: staff } = useRepoQuery(["staff"], (r) => r.listStaff(), []);
  const { data: devices } = useRepoQuery(["devices"], (r) => r.listDevices(), []);

  const hasKitchenDisplay = restaurant?.hasKitchenDisplay ?? true;
  const alertMinutes = restaurant?.alertMinutes ?? 12;

  // Sesión y roles
  const [barNameInput, setBarNameInput] = useState(null); // null = usar el nombre guardado
  const barName = barNameInput ?? restaurant?.name ?? "";
  const [accessRole, setAccessRole] = useState(null); // null | 'waiter' | 'kitchen' | 'manager'
  const [pinLocked, setPinLocked] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [activeStaff, setActiveStaff] = useState(null);
  const [view, setView] = useState("floor"); // 'floor' | 'kds' | 'cash' | 'team'
  const [toast, setToast] = useState(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  /** Ejecuta una acción del repositorio mostrando el error en un toast si falla. */
  const runAction = useCallback(
    async (action, successMsg) => {
      try {
        const result = await action();
        if (successMsg) showToast(typeof successMsg === "function" ? successMsg(result) : successMsg);
        return result;
      } catch (err) {
        showToast(repoErrorMessage(err));
        return undefined;
      }
    },
    [showToast]
  );

  // ── Vinculación por QR (/vincular?token=...) ───────────────────────────────
  const [bindToken, setBindToken] = useState(() => {
    try {
      const url = new URL(window.location.href);
      return appPath(url.pathname) === "/vincular" ? url.searchParams.get("token") ?? "" : null;
    } catch {
      return null;
    }
  });
  const [bindLabel, setBindLabel] = useState("");
  const [bindError, setBindError] = useState(null);
  // Dispositivo vinculado en este navegador: { deviceId, role, label }
  const [deviceSession, setDeviceSession] = useState(() => production?.device ?? null);
  // Alta de un local nuevo: null | "form" | { restaurantName, ownerName } (bienvenida)
  const [onboarding, setOnboarding] = useState(null);
  const [showQrSheet, setShowQrSheet] = useState(false);
  const [showKiosk, setShowKiosk] = useState(false);
  const [enteredViaDevice, setEnteredViaDevice] = useState(false);
  // QR de gerente: solicitud pendiente de segunda barrera y desbloqueo con PIN de gerente
  const [pendingManager, setPendingManager] = useState(null);
  const [managerCode, setManagerCode] = useState("");
  const [unlockPrompt, setUnlockPrompt] = useState(false);
  const [unlockPin, setUnlockPin] = useState("");
  const [unlockError, setUnlockError] = useState(null);
  const { data: pendingStatus } = useRepoQuery(
    ["devices"],
    (r) => (pendingManager ? r.getManagerBindRequest(pendingManager.id) : Promise.resolve(null)),
    null,
    [pendingManager?.id]
  );
  const thisDevice = deviceSession ? devices.find((d) => d.id === deviceSession.deviceId) : null;
  const thisDeviceRevoked = Boolean(thisDevice?.revokedAt);

  // Si el gerente desconecta este dispositivo, se le saca de la app al momento.
  useEffect(() => {
    if (accessRole && enteredViaDevice && thisDeviceRevoked) {
      setAccessRole(null);
      setEnteredViaDevice(false);
      showToast("Este dispositivo ha sido desconectado por el gerente. Escanea el QR nuevo.");
    }
  }, [accessRole, enteredViaDevice, thisDeviceRevoked, showToast]);

  // Si otro gerente aprueba la solicitud mientras esta pantalla espera, se avanza sola.
  const approvedDevice = pendingManager && pendingStatus?.request?.id === pendingManager.id ? pendingStatus.device : null;
  useEffect(() => {
    if (approvedDevice) finishManagerBinding(approvedDevice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approvedDevice?.id]);

  const clearBindUrl = useCallback(() => {
    if (appPath(window.location.pathname) === "/vincular") window.history.replaceState(null, "", import.meta.env.BASE_URL);
  }, []);

  // Plano y zonas
  const [zoneIdState, setZoneId] = useState(null);
  const zoneId = zoneIdState ?? zones[0]?.id ?? null;
  const currentZone = zones.find((z) => z.id === zoneId) ?? null;
  const [floorMode, setFloorMode] = useState("service"); // 'service' | 'edit'
  // Borrador local del plano mientras se edita (null en modo servicio).
  const [floorDraft, setFloorDraft] = useState(null);
  const tables = floorDraft ?? repoTables;
  const [tableHistory, setTableHistory] = useState([]);
  const [selectedEditId, setSelectedEditId] = useState(null);
  const [showSeats, setShowSeats] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [deleteBlockedId, setDeleteBlockedId] = useState(null);
  const [floorDirty, setFloorDirty] = useState(false);
  const hasUnsavedFloor = floorDraft !== null && floorDirty;
  const [activeTableId, setActiveTableId] = useState(null);
  const [groupSelectIds, setGroupSelectIds] = useState([]);
  // Unir mesas: se activa el modo y se tocan las mesas (sin casillas diminutas).
  const [joinMode, setJoinMode] = useState(false);
  // En servicio, el móvil ve las mesas en lista (tarjetas grandes); el plano sigue disponible.
  const [serviceLayout, setServiceLayout] = useState(() => {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("tf.serviceLayout") : null;
    if (saved === "map" || saved === "list") return saved;
    return typeof window !== "undefined" && window.innerWidth < 640 ? "list" : "map";
  });
  const chooseServiceLayout = (layout) => {
    setServiceLayout(layout);
    try {
      localStorage.setItem("tf.serviceLayout", layout);
    } catch {
      /* sin almacenamiento: solo para esta sesión */
    }
  };
  const toggleGroupSelect = (id) =>
    setGroupSelectIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const tableGroups = useMemo(
    () =>
      tableGroupsRaw.map((g) => ({
        ...g,
        label: g.memberIds.map((id) => repoTables.find((t) => t.id === id)?.label ?? "?").join("+"),
      })),
    [tableGroupsRaw, repoTables]
  );

  // Comandas y cobro
  const tickets = useMemo(() => Object.fromEntries(openTickets.map((t) => [t.tableId, t])), [openTickets]);
  const [category, setCategory] = useState("drinks");
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payMethod, setPayMethod] = useState("card"); // 'card' | 'cash' | 'mixed'
  const [tipEurInput, setTipEurInput] = useState("0.00");
  const [cardEurInput, setCardEurInput] = useState("0.00");
  const [cashReceivedEur, setCashReceivedEur] = useState("0.00");
  const [tipSplitMode, setTipSplitMode] = useState("hours");
  const [closeShiftConfirm, setCloseShiftConfirm] = useState(false);

  // KDS / Comandas
  const [kdsStation, setKdsStation] = useState("all");
  const [kdsOnlyDelayed, setKdsOnlyDelayed] = useState(false);
  const [kdsHideReady, setKdsHideReady] = useState(false);
  const [kdsSound, setKdsSound] = useState(true);
  const [kdsLayout, setKdsLayout] = useState("auto"); // 'auto' | 'compact' | 'grid'
  const [expandedKdsIds, setExpandedKdsIds] = useState({});


  const activeTable = useMemo(
    () => tables.find((t) => t.id === activeTableId) || null,
    [tables, activeTableId]
  );

  const selectedEditElement = useMemo(
    () => tables.find((t) => t.id === selectedEditId) || null,
    [tables, selectedEditId]
  );

  const activeLines = useMemo(
    () => (activeTable ? tickets[activeTable.id]?.lines || [] : []),
    [activeTable, tickets]
  );

  const activeTicket = activeTable ? tickets[activeTable.id] ?? null : null;
  // Lo que queda por cobrar: sin invitaciones ni anulaciones, con descuento y restando lo ya cobrado.
  const activeSubtotal = useMemo(() => (activeTicket ? ticketTotals(activeTicket).remainingCents : 0), [activeTicket]);
  const activeHasLines = activeLines.some((l) => l.voidReason === null);
  const [splitChoice, setSplitChoice] = useState(null);
  const checkoutAmount = splitChoice ? splitChoice.amountCents : activeSubtotal;
  const [preBillOpen, setPreBillOpen] = useState(false);

  const draftCount = useMemo(
    () => activeLines.filter((l) => l.status === "draft").reduce((acc, l) => acc + l.qty, 0),
    [activeLines]
  );

  const cashSummary = useMemo(() => summarizePayments(payments), [payments]);

  const tipCentsPreview = useMemo(() => parseEurToCents(tipEurInput), [tipEurInput]);
  const settlement = useMemo(
    () =>
      computeSettlement({
        method: payMethod,
        subtotalCents: checkoutAmount,
        tipCents: tipCentsPreview,
        cardCents: parseEurToCents(cardEurInput),
        cashGivenCents: parseEurToCents(cashReceivedEur),
      }),
    [payMethod, checkoutAmount, tipCentsPreview, cardEurInput, cashReceivedEur]
  );
  const { totalCents: totalPreview, remainingCents, changeCents } = settlement;
  // Todo invitado (0 €) también se puede cerrar.
  const isPaymentSettled = !splitChoice?.error && (settlement.settled || (checkoutAmount === 0 && !splitChoice?.part));

  const enterRole = useCallback(
    async (role, viaDevice = false) => {
      const members = await repo.listStaff();
      // En producción nadie entra «como» otra persona: el dueño es él mismo y en sala cada uno teclea su PIN.
      const member = production
        ? production.owner
          ? members.find((s) => s.role === "owner") || members.find((s) => s.role === "manager") || null
          : null
        : members.find((s) => s.role === role) || members[0] || null;
      setAccessRole(role);
      setEnteredViaDevice(viaDevice);
      setActiveStaff(member);
      setPinLocked(Boolean(production && role === "waiter"));
      setPinInput("");
      setFloorMode("service");
      setFloorDraft(null);
      setSelectedEditId(null);
      setView(role === "kitchen" ? "kds" : "floor");
      if (member) showToast(`Hola, ${member.fullName}`);
    },
    [repo, showToast, production]
  );

  const handlePinVerify = useCallback(
    async (pin) => {
      // En un dispositivo de gerente solo vale un PIN de gerente (y es lo que lo desbloquea en servidor).
      const managerOnly = enteredViaDevice && deviceSession?.role === "manager";
      let member;
      try {
        member = await repo.verifyPin(pin, { managerOnly });
      } catch (err) {
        setPinInput("");
        showToast(repoErrorMessage(err));
        return;
      }
      if (!member) {
        setPinInput("");
        showToast(managerOnly ? "PIN de gerente no válido" : "PIN no válido");
        return;
      }
      setActiveStaff(member);
      // Un dispositivo vinculado no cambia de rol por el PIN (un gerente en el móvil de sala sigue en sala).
      const staffRole = member.role === "owner" ? "manager" : member.role;
      setAccessRole(enteredViaDevice && deviceSession ? deviceSession.role : staffRole);
      setPinLocked(false);
      setPinInput("");
      showToast(`Turno activo · ${member.fullName}`);
    },
    [repo, showToast, enteredViaDevice, deviceSession]
  );

  const commitBarName = useCallback(() => {
    if (barNameInput === null) return;
    const name = barNameInput.trim();
    if (name && name !== restaurant?.name) void runAction(() => repo.updateSettings({ name }));
    setBarNameInput(null);
  }, [barNameInput, restaurant, repo, runAction]);

  const setTableStatus = useCallback(
    (tableId, status) => runAction(() => repo.setTableStatus(tableId, status)),
    [repo, runAction]
  );

  // Nota rápida para el próximo producto que se pida (luego se borra sola).
  const [pendingNote, setPendingNote] = useState(null);
  const [customNoteOpen, setCustomNoteOpen] = useState(false);
  useEffect(() => {
    setPendingNote(null);
    setCustomNoteOpen(false);
  }, [activeTableId, category]);
  // Producto con opciones (punto, tamaño, extras): primero se eligen.
  const [pickerItem, setPickerItem] = useState(null);
  const addMenuItemToTable = useCallback(
    async (tableId, item, picked, forcePicker = false) => {
      // Solo se pregunta si hay algo obligatorio (p. ej. el punto); lo opcional, con el botón «Opciones».
      if (!picked && (forcePicker || item.modifierGroups.some((g) => g.min > 0))) {
        setPickerItem(item);
        return;
      }
      const note = pendingNote;
      setPendingNote(null);
      setCustomNoteOpen(false);
      setPickerItem(null);
      await runAction(
        () =>
          repo.addLine(tableId, item.id, {
            staffId: activeStaff?.id,
            note: note ?? undefined,
            ...(picked && { modifiers: picked.modifiers, course: picked.course }),
          }),
        note ? `${item.name} · ${note}` : undefined
      );
    },
    [repo, runAction, activeStaff, pendingNote]
  );

  const changeDraftQty = useCallback(
    (line, delta) => runAction(() => repo.setDraftLineQty(line.id, line.qty + delta)),
    [repo, runAction]
  );

  const sendDraftToKds = useCallback(
    (tableId) =>
      runAction(
        () => repo.sendDraftLines(tableId),
        hasKitchenDisplay ? "Comanda enviada" : "Comanda anotada (sin pantalla en cocina)"
      ),
    [repo, runAction, hasKitchenDisplay]
  );

  const openCheckout = useCallback(() => {
    setPayMethod("card");
    setTipEurInput("0.00");
    setCardEurInput((activeSubtotal / 100).toFixed(2));
    setCashReceivedEur("0.00");
    setSplitChoice(null);
    setCheckoutOpen(true);
  }, [activeSubtotal]);

  const confirmCheckout = useCallback(async () => {
    if (!activeTable || !activeTicket || !isPaymentSettled) return;
    const label = activeTable.label;
    const part = splitChoice?.part;
    const plan = planCheckout(activeTicket, part);
    const payment = await runAction(() =>
      repo.checkoutTable({
        tableId: activeTable.id,
        method: payMethod,
        tipCents: tipCentsPreview,
        cardCents: parseEurToCents(cardEurInput),
        cashGivenCents: parseEurToCents(cashReceivedEur),
        staffId: activeStaff?.id,
        part,
        clientOpId: crypto.randomUUID(),
      })
    );
    if (!payment) return;
    setCheckoutOpen(false);
    if (plan.ok && !plan.closes) {
      if (part && "amountCents" in part) rememberSharePaid(activeTicket.id);
      showToast(`Cobrado ${fmtEur(payment.subtotalCents)} · quedan ${fmtEur(Math.max(0, activeSubtotal - payment.subtotalCents))}`);
      return;
    }
    setActiveTableId(null);
    showToast(`Mesa ${label} cobrada · Limpieza`);
  }, [activeTable, activeTicket, isPaymentSettled, splitChoice, activeSubtotal, repo, runAction, payMethod, tipCentsPreview, cardEurInput, cashReceivedEur, activeStaff, showToast]);

  // ── Edición del plano (borrador local + deshacer) ─────────────────────────
  const beginFloorEdit = useCallback(() => {
    setFloorDraft(repoTables);
    setTableHistory([]);
    setFloorDirty(false);
    setFloorMode("edit");
  }, [repoTables]);

  const pushUndo = useCallback((snapshot) => {
    setTableHistory((prev) => [...prev.slice(-19), snapshot]);
    setFloorDirty(true);
  }, []);

  const handleUndo = useCallback(() => {
    if (tableHistory.length === 0) return;
    setFloorDraft(tableHistory[tableHistory.length - 1]);
    setTableHistory((prev) => prev.slice(0, -1));
    setFloorDirty(true);
    showToast("Cambio deshecho");
  }, [tableHistory, showToast]);

  const updateTableElement = useCallback(
    (id, updater, recordUndo = false) => {
      setFloorDraft((prev) => {
        if (!prev) return prev;
        if (recordUndo) setTableHistory((h) => [...h.slice(-19), prev]);
        return prev.map((t) => {
          if (t.id !== id) return t;
          const patch = typeof updater === "function" ? updater(t) : updater;
          return normalizeElement({ ...t, ...patch });
        });
      });
      setFloorDirty(true);
    },
    []
  );

  /** Guarda el borrador de todas las zonas. Devuelve true si se guardó. */
  const saveFloorDraft = useCallback(async () => {
    if (!floorDraft) return true;
    try {
      for (const zone of zones) {
        await repo.saveFloorLayout(zone.id, floorDraft.filter((t) => t.zoneId === zone.id));
      }
      const fresh = await repo.listFloorElements();
      setFloorDraft(fresh);
      setTableHistory([]);
      setFloorDirty(false);
      showToast("Plano guardado");
      return true;
    } catch (err) {
      showToast(repoErrorMessage(err));
      return false;
    }
  }, [floorDraft, zones, repo, showToast]);

  const handleSaveFloorLayout = useCallback(() => void saveFloorDraft(), [saveFloorDraft]);

  const toggleFloorMode = useCallback(async () => {
    if (floorMode === "service") {
      beginFloorEdit();
      return;
    }
    // Al salir del editor se guarda automáticamente (nada se pierde con prisas).
    if (hasUnsavedFloor && !(await saveFloorDraft())) return;
    setFloorDraft(null);
    setTableHistory([]);
    setFloorDirty(false);
    setSelectedEditId(null);
    setDeleteBlockedId(null);
    setFloorMode("service");
  }, [floorMode, beginFloorEdit, hasUnsavedFloor, saveFloorDraft]);

  const handleDeleteElement = useCallback(
    (tableId) => {
      const target = tables.find((t) => t.id === tableId);
      if (!target) return;
      if ((tickets[tableId]?.lines || []).length > 0) {
        setDeleteBlockedId(tableId);
        return;
      }
      pushUndo(tables);
      setFloorDraft((prev) => prev && prev.filter((t) => t.id !== tableId));
      setSelectedEditId((cur) => (cur === tableId ? null : cur));
      setDeleteBlockedId(null);
      showToast(`${target.label} eliminado del plano (pulsa Guardar)`);
    },
    [tables, tickets, pushUndo, showToast]
  );

  // ── Cierre de turno: vista previa del reparto con las horas fichadas ──────
  const { data: tipPreview } = useRepoQuery(
    ["payments", "shift", "time_entries", "staff"],
    (r) => (closeShiftConfirm ? r.previewTipDistribution(tipSplitMode) : Promise.resolve(null)),
    null,
    [closeShiftConfirm, tipSplitMode]
  );
  const tipDistribution = useMemo(
    () =>
      (tipPreview?.allocations ?? []).map((a) => ({
        id: a.staffId,
        fullName: staff.find((s) => s.id === a.staffId)?.fullName ?? "—",
        shareCents: a.shareCents,
      })),
    [tipPreview, staff]
  );

  const confirmCloseShift = useCallback(async () => {
    const closure = await runAction(() => repo.closeShift(tipSplitMode), "Turno cerrado y reparto guardado");
    if (closure) setCloseShiftConfirm(false);
  }, [repo, runAction, tipSplitMode]);

  // Unión de mesas
  const handleCreateGroup = async () => {
    if (groupSelectIds.length < 2) return;
    const label = groupSelectIds.map((id) => tables.find((t) => t.id === id)?.label).join("+");
    const group = await runAction(() => repo.createTableGroup(groupSelectIds), `Mesas unidas: ${label}`);
    if (group) {
      setGroupSelectIds([]);
      setJoinMode(false);
    }
  };

  const handleDuplicateElement = (el) => {
    if (floorMode !== "edit" || accessRole !== "manager" || !floorDraft) return;
    pushUndo(tables);
    const copy = duplicateElement(el, `new_${Date.now()}`, nextLabel(el.label, floorDraft.map((t) => t.label)));
    setFloorDraft((prev) => [...prev, copy]);
    setSelectedEditId(copy.id);
    showToast(`${copy.label} añadida`);
  };

  // Añadir nueva mesa en modo editar plano
  const handleAddTable = () => {
    if (floorMode !== "edit" || accessRole !== "manager" || !floorDraft || !zoneId) return;
    pushUndo(tables);
    const zoneName = zones.find((z) => z.id === zoneId)?.name ?? "";
    const prefix = /terraza/i.test(zoneName) ? "T" : "M";
    const zoneTables = tables.filter((t) => t.zoneId === zoneId);
    const usedNums = new Set(
      zoneTables
        .map((t) => {
          const m = t.label.match(new RegExp(`^${prefix}(\\d+)$`, "i"));
          return m ? Number(m[1]) : null;
        })
        .filter((n) => n !== null)
    );
    let nextNum = 1;
    while (usedNums.has(nextNum)) nextNum += 1;

    const col = zoneTables.length % 4;
    const row = Math.floor(zoneTables.length / 4);
    const newTable = normalizeElement({
      id: `new_${Date.now()}`,
      zoneId,
      label: `${prefix}${nextNum}`,
      shape: "square",
      style: "standard",
      seats: 4,
      xPct: Math.min(78, 8 + col * 20),
      yPct: Math.min(72, 14 + row * 24),
      wPct: 16,
      hPct: 18,
      rotationDeg: 0,
      status: "free",
    });
    setFloorDraft((prev) => [...prev, newTable]);
    setSelectedEditId(newTable.id);
    showToast(`Mesa ${newTable.label} añadida`);
  };

  // Drag en modo editar con coordenadas en porcentaje (0-100%)
  const dragRef = useRef(null);
  const canvasRef = useRef(null);
  const handleTablePointerDown = (e, table) => {
    if (floorMode !== "edit" || accessRole !== "manager") return;
    e.stopPropagation();
    setSelectedEditId(table.id);
    setDeleteBlockedId(null);
    pushUndo(tables);
    const rect = canvasRef.current?.getBoundingClientRect();
    dragRef.current = {
      id: table.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: table.xPct,
      origYPct: table.yPct,
      widthPx: rect?.width || 800,
      heightPx: rect?.height || 420,
    };
  };

  useEffect(() => {
    const onMove = (e) => {
      if (!dragRef.current) return;
      const { id, startX, startY, origXPct, origYPct, widthPx, heightPx } = dragRef.current;
      const rawX = origXPct + ((e.clientX - startX) / widthPx) * 100;
      const rawY = origYPct + ((e.clientY - startY) / heightPx) * 100;
      const nx = snapToGrid ? snapPct(rawX) : rawX;
      const ny = snapToGrid ? snapPct(rawY) : rawY;
      setFloorDraft((prev) =>
        prev && prev.map((t) => (t.id === id ? normalizeElement({ ...t, xPct: nx, yPct: ny }) : t))
      );
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [snapToGrid]);

  const handleResetDemo = () => {
    if (typeof repo.reset !== "function") return;
    repo.reset();
    setFloorDraft(null);
    setTableHistory([]);
    setFloorDirty(false);
    setFloorMode("service");
    setSelectedEditId(null);
    setDeleteBlockedId(null);
    setActiveTableId(null);
    setCheckoutOpen(false);
    setGroupSelectIds([]);
    setDeviceSession(null);
    setEnteredViaDevice(false);
    showToast(`Demo restaurada (${restaurant?.name ?? "Bar La Esquina"})`);
  };

  const toggleItemReady = (line) => {
    if (accessRole === "waiter" && hasKitchenDisplay) return;
    void runAction(() => (line.status === "ready" ? repo.reopenLine(line.id) : repo.markLineReady(line.id)));
  };


  const exportCsv = () => {
    const header = "id,mesa,metodo,subtotal_eur,propina_eur,tarjeta_eur,efectivo_eur,total_eur,fecha\n";
    const eur = (c) => (c / 100).toFixed(2);
    const rows = payments
      .map((p) => [p.id, p.tableLabel, p.method, eur(p.subtotalCents), eur(p.tipCents), eur(p.cardCents), eur(p.cashCents), eur(p.totalCents), p.paidAt].join(","))
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "turnofacil_caja.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const confirmBinding = async () => {
    try {
      const res = await repo.redeemDeviceLink(bindToken ?? "", bindLabel);
      if (res.status === "pending_approval") {
        setPendingManager(res.request);
        setManagerCode("");
        setBindError(null);
        return;
      }
      const device = res.device;
      setDeviceSession({ deviceId: device.id, role: device.role, label: device.label });
      setBindToken(null);
      setBindLabel("");
      setBindError(null);
      clearBindUrl();
      await enterRole(device.role, true);
      showToast(`Dispositivo vinculado · ${device.label}`);
    } catch (err) {
      setBindError(repoErrorMessage(err));
    }
  };

  const finishManagerBinding = (device) => {
    setDeviceSession({ deviceId: device.id, role: device.role, label: device.label });
    setPendingManager(null);
    setManagerCode("");
    setBindToken(null);
    setBindLabel("");
    setBindError(null);
    clearBindUrl();
    setUnlockPin("");
    setUnlockError(null);
    setUnlockPrompt(true);
    showToast(`Acceso de gerente confirmado · ${device.label}`);
  };

  const confirmManagerCode = async () => {
    try {
      const device = await repo.confirmManagerBinding(pendingManager.id, managerCode);
      finishManagerBinding(device);
    } catch (err) {
      setManagerCode("");
      setBindError(repoErrorMessage(err));
    }
  };

  const unlockManager = async () => {
    try {
      const member = await repo.verifyPin(unlockPin, { managerOnly: true });
      setUnlockPin("");
      if (!member) {
        setUnlockError("PIN de gerente no válido");
        return;
      }
      setUnlockPrompt(false);
      setUnlockError(null);
      await enterRole("manager", true);
      setActiveStaff(member);
    } catch (err) {
      setUnlockPin("");
      setUnlockError(repoErrorMessage(err));
    }
  };

  const pendingResolved = pendingStatus?.request?.status;
  const demoMail = repo.kind === "demo" && pendingManager && typeof repo.demoOutbox === "function" ? repo.demoOutbox().at(-1) : null;

  // Hoja de QR imprimible (tras el alta o desde Equipo). Sin modo oscuro: es para papel.
  if (showQrSheet) {
    return <QrSheet onClose={() => setShowQrSheet(false)} />;
  }

  // Demo: la carta QR tal como la ve el cliente, con los mismos datos (el pedido llega a la sala).
  if (guestPreviewToken && guestMenu) {
    return <GuestMenuPage service={guestMenu} token={guestPreviewToken} onExit={() => setGuestPreviewToken(null)} />;
  }
  if (showTableQr) {
    return (
      <TableQrSheet
        onClose={() => setShowTableQr(false)}
        onPreview={guestMenu ? (token) => setGuestPreviewToken(token) : undefined}
        onToast={showToast}
      />
    );
  }

  // Kiosco de fichaje por PIN (tablet compartida). Solo en un dispositivo del local.
  if (showKiosk) {
    return <KioskScreen restaurantName={restaurant?.name ?? ""} onExit={() => setShowKiosk(false)} />;
  }

  // Alta de un local nuevo con código de activación y bienvenida
  if (onboarding && !accessRole) {
    return (
      <div className={darkMode ? "dark" : ""}>
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          {onboarding === "form" ? (
            <OnboardingForm
              onCancel={() => setOnboarding(null)}
              onDone={(_result, input) => {
                // El local nuevo no tiene dispositivos: lo vinculado a la demo deja de valer aquí.
                setDeviceSession(null);
                setEnteredViaDevice(false);
                setOnboarding({ restaurantName: input.restaurantName.trim(), ownerName: input.ownerName.trim() });
              }}
            />
          ) : (
            <WelcomeGuide
              restaurantName={onboarding.restaurantName}
              ownerName={onboarding.ownerName}
              onPrintSheet={() => setShowQrSheet(true)}
              onEnter={async () => {
                setOnboarding(null);
                await enterRole("manager");
              }}
            />
          )}
        </div>
      </div>
    );
  }

  // Pantalla: confirmar acceso de gerente (código al email del dueño o aprobación de otro gerente)
  if (pendingManager && !accessRole) {
    const closed = pendingResolved === "rejected" || pendingResolved === "expired";
    return (
      <div className={darkMode ? "dark" : ""}>
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void confirmManagerCode();
            }}
            className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-6 shadow-xl dark:bg-slate-900"
            aria-label="Confirmar acceso de gerente"
          >
            <div className="flex flex-col items-center text-center">
              <ShieldCheck className="h-10 w-10 text-indigo-600" />
              <h1 className="mt-2 text-xl font-extrabold">Confirma el acceso de gerente</h1>
              <p className="text-sm text-slate-500">
                «{pendingManager.label}» · {restaurant?.name ?? ""}
              </p>
            </div>
            {closed ? (
              <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                {pendingResolved === "expired"
                  ? "La solicitud ha caducado. Vuelve a escanear el QR de gerente."
                  : "La solicitud se ha rechazado. Habla con el dueño o vuelve a escanear el QR."}
              </p>
            ) : (
              <>
                <p className="text-sm">
                  Hemos enviado un código de 6 dígitos a <strong>{pendingManager.sentTo}</strong>. Caduca a las{" "}
                  {new Date(pendingManager.expiresAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}.
                </p>
                <label className="block text-xs font-bold">
                  Código del email
                  <input
                    value={managerCode}
                    onChange={(e) => setManagerCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="••••••"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white py-3 text-center text-2xl font-black tracking-[0.4em] dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                {bindError && (
                  <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                    {bindError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={managerCode.length !== 6}
                  className="min-h-[52px] w-full rounded-xl bg-emerald-600 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Confirmar
                </button>
                <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <strong>¿Sin acceso al email?</strong> Pide a un gerente que apruebe «{pendingManager.label}» en <strong>Equipo</strong>. Esta
                  pantalla avanzará sola.
                </p>
                {demoMail && (
                  <div className="rounded-xl border-2 border-dashed border-indigo-300 p-3 text-xs dark:border-indigo-800" aria-label="Buzón del dueño (demo)">
                    <div className="mb-1 flex items-center gap-1.5 font-extrabold text-indigo-700 dark:text-indigo-300">
                      <Mail className="h-3.5 w-3.5" /> Buzón del dueño (solo demo)
                    </div>
                    <div className="text-slate-500">Para: {demoMail.to}</div>
                    <div className="font-bold">{demoMail.subject}</div>
                    <div className="mt-1 font-mono text-lg font-black tracking-widest">{demoMail.code}</div>
                  </div>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setPendingManager(null);
                setManagerCode("");
                setBindError(null);
                setBindToken(null);
                clearBindUrl();
              }}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 text-xs font-bold dark:border-slate-700"
            >
              {closed ? "Volver" : "Cancelar"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Pantalla: desbloquear un dispositivo de gerente con PIN de gerente
  if (unlockPrompt && !accessRole) {
    return (
      <div className={darkMode ? "dark" : ""}>
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void unlockManager();
            }}
            className="w-full max-w-xs space-y-4 rounded-3xl bg-white p-6 text-center shadow-xl dark:bg-slate-900"
            aria-label="PIN de gerente"
          >
            <KeyRound className="mx-auto h-8 w-8 text-emerald-600" />
            <h1 className="text-xl font-extrabold">PIN de gerente</h1>
            <p className="text-xs text-slate-500">
              {deviceSession?.label ?? "Este dispositivo"} · el PIN de un camarero no sirve aquí.
              {repo.kind === "demo" && " Demo: 4567"}
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              value={unlockPin}
              onChange={(e) => setUnlockPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="••••"
              aria-label="PIN de gerente"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 text-center text-2xl font-black tracking-[0.5em] dark:border-slate-700 dark:bg-slate-800"
            />
            {unlockError && (
              <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                {unlockError}
              </p>
            )}
            <button
              type="submit"
              disabled={unlockPin.length !== 4}
              className="min-h-[52px] w-full rounded-xl bg-slate-900 text-sm font-extrabold text-white disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950"
            >
              Desbloquear
            </button>
            <button
              type="button"
              onClick={() => {
                setUnlockPrompt(false);
                setUnlockError(null);
                setUnlockPin("");
              }}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 text-xs font-bold dark:border-slate-700"
            >
              Cancelar
            </button>
          </form>
        </div>
      </div>
    );
  }

  const simulateScan = async (role) => {
    const printed = await runAction(() => repo.getPrintedLink(role));
    setBindError(null);
    setBindToken(printed?.token ?? "");
  };

  // Pantalla de vinculación (al abrir el enlace del QR)
  if (bindToken !== null && !accessRole) {
    return (
      <div className={darkMode ? "dark" : ""}>
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void confirmBinding();
            }}
            className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-6 shadow-xl dark:bg-slate-900"
            aria-label="Vincular dispositivo"
          >
            <div className="flex flex-col items-center text-center">
              <TurnoFacilLogo size={48} />
              <h1 className="mt-3 text-xl font-extrabold">Vincular este dispositivo</h1>
              <p className="text-sm text-slate-500">{restaurant?.name ?? ""}</p>
            </div>
            <label className="block text-xs font-bold">
              Nombre de este dispositivo
              <input
                value={bindLabel}
                onChange={(e) => setBindLabel(e.target.value)}
                placeholder="p. ej. Móvil de Lucía"
                maxLength={40}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
              />
            </label>
            <label className="block text-xs font-bold">
              Código del QR
              <input
                value={bindToken}
                onChange={(e) => setBindToken(e.target.value)}
                placeholder="TF-..."
                autoCapitalize="characters"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </label>
            {bindError && (
              <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                {bindError}
              </p>
            )}
            <button type="submit" className="min-h-[52px] w-full rounded-xl bg-emerald-600 text-sm font-extrabold text-white hover:bg-emerald-700">
              Vincular
            </button>
            <button
              type="button"
              onClick={() => {
                setBindToken(null);
                setBindError(null);
                clearBindUrl();
              }}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 text-xs font-bold dark:border-slate-700"
            >
              Cancelar
            </button>
            <p className="text-center text-[11px] text-slate-500">
              El QR solo une este dispositivo al local y a su rol. Cada persona se identifica después con su PIN.
            </p>
          </form>
        </div>
      </div>
    );
  }

  // Pantalla /acceso
  if (!accessRole) {
    return (
      <div className={darkMode ? "dark" : ""}>
        <div className="relative flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white min-h-11 px-3 py-2 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            title="Cambiar tema"
          >
            {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            <span>{darkMode ? "Modo claro" : "Modo oscuro"}</span>
          </button>

          <div className="w-full max-w-2xl space-y-6">
            <div className="flex flex-col items-center text-center">
              <TurnoFacilLogo size={56} className="shadow-md rounded-2xl" />
              <h1 className="mt-3 text-2xl font-extrabold">TurnoFácil</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {barName.trim() || "Tu bar"} · Acceso rápido por rol
              </p>
              {!production && (
              <div className="mt-3 w-full max-w-xs">
                <label htmlFor="demo-bar-name" className="sr-only">
                  Nombre de tu bar para la demo
                </label>
                <input
                  id="demo-bar-name"
                  type="text"
                  value={barName}
                  onChange={(e) => setBarNameInput(e.target.value)}
                  onBlur={commitBarName}
                  placeholder="Nombre de tu bar..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-center text-sm font-bold text-slate-900 shadow-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              )}
            </div>

            {production?.owner && (
              <button
                type="button"
                onClick={() => enterRole("manager")}
                className="flex min-h-20 w-full items-center justify-center gap-3 rounded-2xl bg-indigo-600 px-6 text-lg font-extrabold text-white shadow"
              >
                <ShieldCheck className="h-7 w-7" /> Entrar como gerente
              </button>
            )}

            {!production && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => enterRole("waiter")}
                className="group flex flex-col items-center gap-3 rounded-2xl border-2 border-slate-200 bg-white p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-emerald-50/70 hover:shadow-[0_0_24px_rgba(16,185,129,0.28)] dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-500 dark:hover:bg-emerald-950/40 dark:hover:shadow-[0_0_28px_rgba(16,185,129,0.35)]"
              >
                <UtensilsCrossed className="h-8 w-8 text-emerald-600 transition-transform duration-200 group-hover:scale-110" />
                <div className="text-center">
                  <div className="font-extrabold">Soy Camarero</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Plano, comandas y cobro</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => enterRole("kitchen")}
                className="group flex flex-col items-center gap-3 rounded-2xl border-2 border-slate-200 bg-white p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-400 hover:bg-amber-50/70 hover:shadow-[0_0_24px_rgba(245,158,11,0.28)] dark:border-slate-800 dark:bg-slate-900 dark:hover:border-amber-500 dark:hover:bg-amber-950/40 dark:hover:shadow-[0_0_28px_rgba(245,158,11,0.35)]"
              >
                <ChefHat className="h-8 w-8 text-amber-600 transition-transform duration-200 group-hover:scale-110" />
                <div className="text-center">
                  <div className="font-extrabold">Soy Cocina / Barra</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Comandas con avisos</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => enterRole("manager")}
                className="group flex flex-col items-center gap-3 rounded-2xl border-2 border-slate-200 bg-white p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400 hover:bg-indigo-50/70 hover:shadow-[0_0_24px_rgba(99,102,241,0.28)] dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/40 dark:hover:shadow-[0_0_28px_rgba(99,102,241,0.35)]"
              >
                <ShieldCheck className="h-8 w-8 text-indigo-600 transition-transform duration-200 group-hover:scale-110" />
                <div className="text-center">
                  <div className="font-extrabold">Soy Gerente</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Plano, Caja, Equipo y QR</div>
                </div>
              </button>
            </div>
            )}

            {deviceSession && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 p-4 ${
                  thisDeviceRevoked
                    ? "border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/40"
                    : "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40"
                }`}
              >
                <div className="flex items-center gap-2 text-sm">
                  <Smartphone className="h-5 w-5" />
                  <div>
                    <div className="font-extrabold">Este dispositivo: {deviceSession.label}</div>
                    <div className="text-xs">
                      {thisDeviceRevoked
                        ? "Desconectado por el gerente. Escanea el QR nuevo para volver a entrar."
                        : deviceSession.role === "kitchen"
                          ? "Vinculado a Cocina / Barra"
                          : deviceSession.role === "manager"
                            ? "Vinculado como Gerente · entra con PIN de gerente"
                            : "Vinculado a Sala"}
                    </div>
                  </div>
                </div>
                {thisDeviceRevoked ? (
                  <button type="button" onClick={() => setDeviceSession(null)} className="min-h-[44px] rounded-xl border border-rose-300 px-4 text-xs font-bold dark:border-rose-800">
                    Olvidar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => (deviceSession.role === "manager" ? setUnlockPrompt(true) : enterRole(deviceSession.role, true))}
                    className="min-h-[44px] rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white"
                  >
                    Entrar
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-2">
              <InstallAppButton />
              {!production && (
              <button
                type="button"
                onClick={() => {
                  if (repo.kind === "demo" && repo.restaurantId !== DEMO_RESTAURANT_ID) {
                    repo.reset();
                    setDeviceSession(null);
                  }
                  void enterRole("manager");
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white min-h-12 px-5 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                Demo guiada (Bar La Esquina)
              </button>
              )}
              {(repo.kind === "demo" || (deviceSession && !thisDeviceRevoked)) && (
                <button
                  type="button"
                  onClick={() => setShowKiosk(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white min-h-12 px-5 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
                >
                  <Clock className="h-3.5 w-3.5 text-indigo-500" />
                  Kiosco de fichaje
                </button>
              )}
              {production ? (
                <button
                  type="button"
                  onClick={() => production.onSignOut()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white min-h-12 px-5 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {production.owner ? "Cerrar sesión" : "Desvincular este dispositivo"}
                </button>
              ) : (
              <button
                type="button"
                onClick={() => setOnboarding("form")}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 min-h-12 px-5 py-2 text-sm font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                <Store className="h-3.5 w-3.5" />
                Dar de alta mi local
              </button>
              )}
              {repo.kind === "demo" &&
                [
                  ["waiter", "Escanear QR Sala (demo)"],
                  ["kitchen", "Escanear QR Cocina (demo)"],
                  ["manager", "Escanear QR Gerente (demo)"],
                ].map(([role, label]) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => simulateScan(role)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 min-h-12 px-5 py-2 text-sm font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
            </div>
            <p className="text-center text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Funciona en los móviles que ya tenéis; no hace falta comprar TPV ni tablets.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const allowedTabs =
    accessRole === "manager"
      ? [
          { id: "floor", label: "Plano", icon: LayoutGrid },
          { id: "kds", label: "Comandas", icon: ClipboardList },
          { id: "reservations", label: "Reservas", icon: CalendarDays },
          { id: "cash", label: "Caja", icon: Wallet },
          { id: "orders", label: "Pedidos", icon: ReceiptEuro },
          { id: "stats", label: "Estadísticas", icon: BarChart3 },
          { id: "menu", label: "Carta", icon: BookOpen },
          { id: "team", label: "Equipo", icon: Users },
          { id: "settings", label: "Ajustes", icon: Settings },
        ]
      : accessRole === "waiter"
        ? [
            { id: "floor", label: "Plano", icon: LayoutGrid },
            { id: "kds", label: "Comandas", icon: ClipboardList },
            { id: "reservations", label: "Reservas", icon: CalendarDays },
          ]
        : [{ id: "kds", label: "Comandas", icon: ClipboardList }];

  const visibleTables = tables.filter((t) => t.zoneId === zoneId);

  return (
    <div className={darkMode ? "dark" : ""}>
      <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        {/* Cabecera */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 max-w-full items-center gap-2">
            <button
              type="button"
              onClick={() => setAccessRole(null)}
              className="flex h-9 w-9 items-center justify-center rounded-xl transition hover:scale-105"
              title="Volver a /acceso"
            >
              <TurnoFacilLogo size={34} />
            </button>
            <span className="hidden text-sm font-extrabold sm:inline">
              {barName.trim() || "TurnoFácil"}
            </span>
            <nav className="flex min-w-0 items-center gap-1 overflow-x-auto">
              {allowedTabs.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setView(t.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl min-h-11 px-4 py-2 text-sm font-bold transition ${
                      view === t.id
                        ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950"
                        : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {activeStaff && (
              <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 md:inline dark:bg-slate-800 dark:text-slate-200">
                {activeStaff.fullName}
              </span>
            )}
            {activeStaff && <ClockButton staff={activeStaff} onToast={showToast} />}
            <button
              type="button"
              onClick={() => {
                setPinLocked(true);
                void repo.lockSession().catch(() => {});
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white min-h-11 px-3 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Bloquear PIN</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAccessRole(null);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 min-h-11 px-3 py-2 text-sm font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
            <button
              type="button"
              onClick={handleResetDemo}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              title="Resetear demo"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              title="Cambiar tema"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>
        <OfflineStatusBar />
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex flex-col items-center gap-2">
          {(accessRole === "waiter" || accessRole === "manager") && (
            <GuestRequestsBar
              requests={guestRequests}
              tables={repoTables}
              staffId={activeStaff?.id ?? null}
              hidden={!!activeTableId}
              onToast={showToast}
              onOpenTable={(tableId) => {
                setView("floor");
                setActiveTableId(tableId);
              }}
            />
          )}
          {hasKitchenDisplay && view === "floor" && (accessRole === "waiter" || accessRole === "manager") && !activeTableId && (
            <PickupBar
              tickets={openTickets}
              tables={repoTables}
              staffId={accessRole === "waiter" ? activeStaff?.id ?? null : null}
              onToast={showToast}
            />
          )}
        </div>

        {/* Contenido */}
        <main className="mx-auto max-w-6xl p-4 pb-40">
          {/* VISTA PLANO */}
          {view === "floor" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {zones.map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => setZoneId(z.id)}
                      className={`rounded-xl min-h-11 px-4 py-2 text-sm font-bold ${
                        zoneId === z.id
                          ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                          : "bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300"
                      }`}
                    >
                      {z.name}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {floorMode === "service" && (
                    <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800" role="group" aria-label="Vista de mesas">
                      {[
                        ["list", "Lista"],
                        ["map", "Mapa"],
                      ].map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={serviceLayout === id}
                          onClick={() => chooseServiceLayout(id)}
                          className={`min-h-11 rounded-lg px-4 text-sm font-bold ${
                            serviceLayout === id ? "bg-white text-slate-900 shadow dark:bg-slate-950 dark:text-white" : "text-slate-500"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                  {floorMode === "service" && !joinMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setJoinMode(true);
                        setGroupSelectIds([]);
                      }}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-bold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                    >
                      <Link2 className="h-4 w-4" /> Unir mesas
                    </button>
                  )}
                  {floorMode === "service" && joinMode && (
                    <>
                      <button
                        type="button"
                        disabled={groupSelectIds.length < 2}
                        onClick={handleCreateGroup}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                      >
                        <Link2 className="h-4 w-4" /> Unir ({groupSelectIds.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setJoinMode(false);
                          setGroupSelectIds([]);
                        }}
                        className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
                      >
                        Cancelar
                      </button>
                    </>
                  )}
                  {accessRole === "manager" && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowSeats((s) => !s)}
                        className={`inline-flex items-center gap-1 rounded-xl border min-h-11 px-4 py-2 text-sm font-bold ${
                          showSeats
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                            : "border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        }`}
                      >
                        <Armchair className="h-3.5 w-3.5" /> {showSeats ? "Sillas ON" : "Sillas OFF"}
                      </button>
                      {floorMode === "edit" && (
                        <>
                          <button
                            type="button"
                            onClick={handleAddTable}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 min-h-11 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
                          >
                            <Plus className="h-3.5 w-3.5" /> Añadir mesa
                          </button>
                          <button
                            type="button"
                            disabled={tableHistory.length === 0}
                            onClick={handleUndo}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white min-h-11 px-4 py-2 text-sm font-bold disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
                          >
                            <Undo2 className="h-3.5 w-3.5" /> Deshacer
                          </button>
                          <button
                            type="button"
                            onClick={() => setSnapToGrid((s) => !s)}
                            className={`rounded-xl border min-h-11 px-3 py-2 text-sm font-bold ${
                              snapToGrid
                                ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                                : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900"
                            }`}
                          >
                            Grid {snapToGrid ? "ON" : "OFF"}
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveFloorLayout}
                            className={`inline-flex items-center gap-1 rounded-xl min-h-11 px-4 py-2 text-sm font-bold text-white ${
                              hasUnsavedFloor ? "bg-indigo-600 hover:bg-indigo-700" : "bg-slate-700"
                            }`}
                          >
                            <Save className="h-3.5 w-3.5" /> Guardar
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={toggleFloorMode}
                        className={`rounded-xl min-h-11 px-4 py-2 text-sm font-bold ${
                          floorMode === "edit"
                            ? "bg-amber-500 text-slate-950"
                            : "border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900"
                        }`}
                      >
                        {floorMode === "edit" ? (hasUnsavedFloor ? "Guardar y salir" : "Salir del editor") : "Editar plano"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {floorMode === "edit" && accessRole === "manager" && currentZone && (
                <ZoneBackgroundControls zone={currentZone} onToast={showToast} />
              )}

              {floorMode === "service" && joinMode && (
                <p className="rounded-xl bg-indigo-50 p-3 text-sm font-bold text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200">
                  Toca las mesas que quieres unir y pulsa «Unir».
                </p>
              )}

              {floorMode === "service" && serviceLayout === "list" && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" data-testid="table-list">
                  {visibleTables
                    .filter((t) => !isStructuralShape(t.shape))
                    .map((table) => {
                      const meta = STATUS_META[table.status] || STATUS_META.free;
                      const ticket = tickets[table.id];
                      const subtotal = ticket ? ticketTotals(ticket).remainingCents : 0;
                      const grp = tableGroups.find((g) => g.memberIds.includes(table.id));
                      const selected = groupSelectIds.includes(table.id);
                      const minutes = ticket ? Math.max(0, Math.floor((Date.now() - Date.parse(ticket.openedAt)) / 60000)) : null;
                      return (
                        <button
                          key={table.id}
                          type="button"
                          onClick={() => (joinMode ? toggleGroupSelect(table.id) : setActiveTableId(table.id))}
                          aria-pressed={joinMode ? selected : undefined}
                          aria-label={`Mesa ${table.label}`}
                          className={`flex min-h-[5.5rem] flex-col justify-between rounded-2xl border-2 p-3 text-left shadow-sm transition active:scale-[0.98] ${meta.bg} ${
                            selected ? "ring-4 ring-indigo-500 ring-offset-2 dark:ring-offset-slate-900" : ""
                          }`}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-xl font-black leading-tight">{table.label}</span>
                            {minutes !== null && <span className="text-xs font-bold opacity-70">{minutes} min</span>}
                          </span>
                          {grp && <span className="text-xs font-bold">Unida: {grp.label}</span>}
                          {guestRequests.some((g) => g.tableId === table.id) && (
                            <span className="self-start rounded-md bg-amber-500 px-1.5 text-xs font-black text-slate-950">
                              Cliente: {guestRequests.filter((g) => g.tableId === table.id).map((g) => (g.kind === "order" ? "pedido" : g.kind === "bill" ? "cuenta" : "camarero")).join(", ")}
                            </span>
                          )}
                          {bookingByTable.get(table.id) && (
                            <span className="self-start rounded-md bg-violet-600 px-1.5 text-xs font-bold text-white">
                              Reserva {new Date(bookingByTable.get(table.id).at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })} · {bookingByTable.get(table.id).name}
                            </span>
                          )}
                          <span className="flex items-end justify-between gap-2">
                            <span className="text-sm font-bold">{meta.label}</span>
                            <span className="text-base font-black">{subtotal > 0 ? fmtEur(subtotal) : `${table.seats} pax`}</span>
                          </span>
                        </button>
                      );
                    })}
                </div>
              )}

              <div className={`grid grid-cols-1 gap-4 lg:grid-cols-12 ${floorMode === "service" && serviceLayout === "list" ? "hidden" : ""}`}>
                <div
                  ref={canvasRef}
                  onClick={() => floorMode === "edit" && setSelectedEditId(null)}
                  className={`relative h-[440px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 ${
                    floorMode === "edit" && accessRole === "manager" ? "lg:col-span-8" : "lg:col-span-12"
                  }`}
                  style={
                    floorMode === "edit" && snapToGrid
                      ? { backgroundImage: "radial-gradient(circle, rgba(100,116,139,0.22) 1px, transparent 1px)", backgroundSize: "20px 20px" }
                      : undefined
                  }
                >
                  {currentZone?.backgroundUrl && (
                    <img
                      src={currentZone.backgroundUrl}
                      alt=""
                      aria-hidden="true"
                      data-testid="zone-background-image"
                      draggable={false}
                      className="pointer-events-none absolute inset-0 h-full w-full select-none object-fill"
                      style={{ opacity: currentZone.backgroundOpacity / 100 }}
                    />
                  )}
                  {visibleTables.map((table) => {
                    const meta = STATUS_META[table.status] || STATUS_META.free;
                    const lines = tickets[table.id]?.lines || [];
                    const subtotal = tickets[table.id] ? ticketTotals(tickets[table.id]).remainingCents : 0;
                    const grp = tableGroups.find((g) => g.memberIds.includes(table.id));
                    const isGrpSelected = groupSelectIds.includes(table.id);
                    const isSelectedEdit = floorMode === "edit" && selectedEditId === table.id;
                    const isStructural = isStructuralShape(table.shape);
                    const customStyle = floorMode === "edit" || isStructural ? styleFill(table.style) : "";
                    const stripe = floorMode !== "edit" && !isStructural && table.style && table.style !== "standard" ? STYLE_SWATCH[table.style] : null;
                    const shapeCls =
                      table.shape === "circle"
                        ? "rounded-full"
                        : table.shape === "wall"
                          ? "rounded-md"
                          : "rounded-2xl";

                    return (
                      <div
                        key={table.id}
                        onPointerDown={(e) => handleTablePointerDown(e, table)}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (floorMode === "edit") {
                            setSelectedEditId(table.id);
                            return;
                          }
                          if (isStructural) return;
                          if (joinMode) toggleGroupSelect(table.id);
                          else setActiveTableId(table.id);
                        }}
                        style={{
                          left: `${table.xPct}%`,
                          top: `${table.yPct}%`,
                          width: `${table.wPct}%`,
                          height: `${table.hPct}%`,
                          transform: `rotate(${table.rotationDeg}deg)`,
                        }}
                        className={`absolute flex select-none flex-col items-center justify-center border-2 shadow-sm transition ${shapeCls} ${
                          customStyle || meta.bg
                        } ${isGrpSelected ? "ring-4 ring-indigo-500 ring-offset-2 dark:ring-offset-slate-900" : ""} ${
                          isSelectedEdit ? "ring-2 ring-amber-400 ring-offset-2 dark:ring-offset-slate-900" : ""
                        } ${floorMode === "edit" ? "cursor-grab active:cursor-grabbing" : isStructural ? "cursor-default" : "cursor-pointer"}`}
                      >
                        <SeatRing seats={table.seats} shape={table.shape} visible={showSeats} />
                        {stripe && (
                          <span aria-hidden="true" className={`pointer-events-none absolute inset-x-[18%] top-1 h-1.5 rounded-full border ${stripe}`} />
                        )}
                        <div style={{ transform: `rotate(${-table.rotationDeg}deg)` }} className="relative z-10 text-center">
                          <div className="text-xs font-black sm:text-sm">{grp ? grp.label : table.label}</div>
                          {!isStructural && (
                            <div className="text-[10px] font-bold opacity-80">
                              {floorMode === "edit"
                                ? `${table.seats} pax`
                                : subtotal > 0
                                  ? `${fmtEur(subtotal)} · ${table.seats} pax`
                                  : `${meta.label} · ${table.seats} pax`}
                            </div>
                          )}
                          {!isStructural && floorMode !== "edit" && bookingByTable.get(table.id) && (
                            <div className="mt-0.5 rounded bg-violet-600 px-1 text-[10px] font-bold text-white" title={`Reserva: ${bookingByTable.get(table.id).name}`}>
                              R {new Date(bookingByTable.get(table.id).at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Inspector lateral (escritorio) en Modo Editar */}
                {floorMode === "edit" && accessRole === "manager" && (
                  <aside className="hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-4 lg:block">
                    {!selectedEditElement ? (
                      <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500">
                        <SlidersHorizontal className="mb-2 h-6 w-6 opacity-60" />
                        <p className="font-bold">Selecciona un elemento del plano</p>
                        <p className="mt-1">Edita etiqueta, forma, tamaño, rotación y sillas.</p>
                      </div>
                    ) : (
                      <div className="space-y-3.5 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                          <span className="font-extrabold uppercase tracking-wider text-slate-500">
                            Inspector · {selectedEditElement.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedEditId(null)}
                            className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div>
                          <label className="mb-1 block font-bold">Etiqueta</label>
                          <input
                            type="text"
                            value={selectedEditElement.label}
                            onChange={(e) => updateTableElement(selectedEditElement.id, { label: e.target.value })}
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block font-bold">Forma / elemento</label>
                          <div className="grid grid-cols-3 gap-1.5">
                            {SHAPE_OPTIONS.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  updateTableElement(
                                    selectedEditElement.id,
                                    {
                                      shape: opt.id,
                                      seats: isStructuralShape(opt.id) ? 0 : selectedEditElement.seats || opt.defaultSeats,
                                      wPct: opt.defaultW,
                                      hPct: opt.defaultH,
                                    },
                                    true
                                  )
                                }
                                className={`min-h-10 rounded-lg border px-2 py-2 font-bold ${
                                  selectedEditElement.shape === opt.id
                                    ? "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                                    : "border-slate-200 dark:border-slate-700"
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <ElementStylePanel
                          element={selectedEditElement}
                          onChange={(patch, undo) => updateTableElement(selectedEditElement.id, patch, undo)}
                          onDuplicate={() => handleDuplicateElement(selectedEditElement)}
                        />

                        <div>
                          <div className="mb-1 flex items-center justify-between font-bold">
                            <span>Tamaño (ancho / alto %)</span>
                            <span>
                              {Math.round(selectedEditElement.wPct)}% × {Math.round(selectedEditElement.hPct)}%
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {SIZE_PRESETS.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => updateTableElement(selectedEditElement.id, { wPct: p.wPct, hPct: p.hPct }, true)}
                                className="min-h-10 rounded-lg border border-slate-200 py-1.5 font-bold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              min="5"
                              max="65"
                              value={Math.round(selectedEditElement.wPct)}
                              onChange={(e) => updateTableElement(selectedEditElement.id, { wPct: e.target.value })}
                              className="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 font-bold dark:border-slate-700 dark:bg-slate-800"
                            />
                            <input
                              type="number"
                              min="4"
                              max="55"
                              value={Math.round(selectedEditElement.hPct)}
                              onChange={(e) => updateTableElement(selectedEditElement.id, { hPct: e.target.value })}
                              className="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 font-bold dark:border-slate-700 dark:bg-slate-800"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between font-bold">
                            <span>Rotación ({selectedEditElement.rotationDeg}°)</span>
                            <RotateCw className="h-3.5 w-3.5 text-slate-400" />
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="345"
                            step="15"
                            value={selectedEditElement.rotationDeg}
                            onChange={(e) => updateTableElement(selectedEditElement.id, { rotationDeg: Number(e.target.value) })}
                            className="w-full accent-indigo-600"
                          />
                          <div className="mt-1.5 grid grid-cols-4 gap-1">
                            {[-15, 15, 0, 90].map((val) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() =>
                                  updateTableElement(
                                    selectedEditElement.id,
                                    (cur) => ({ rotationDeg: val === 0 || val === 90 ? val : cur.rotationDeg + val }),
                                    true
                                  )
                                }
                                className="min-h-10 rounded-lg border border-slate-200 py-1.5 font-bold dark:border-slate-700"
                              >
                                {val > 0 && val !== 90 ? `+${val}°` : `${val}°`}
                              </button>
                            ))}
                          </div>
                        </div>

                        {!isStructuralShape(selectedEditElement.shape) && (
                          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                            <span className="font-bold">Comensales (0–20)</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => updateTableElement(selectedEditElement.id, (cur) => ({ seats: cur.seats - 1 }))}
                                className="rounded-lg border border-slate-300 p-1 dark:border-slate-600"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="w-6 text-center font-black">{selectedEditElement.seats}</span>
                              <button
                                type="button"
                                onClick={() => updateTableElement(selectedEditElement.id, (cur) => ({ seats: cur.seats + 1 }))}
                                className="rounded-lg border border-slate-300 p-1 dark:border-slate-600"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="pt-1">
                          {deleteBlockedId === selectedEditElement.id ? (
                            <div className="space-y-1.5 rounded-xl border border-rose-300 bg-rose-50 p-2.5 dark:border-rose-800 dark:bg-rose-950/50">
                              <p className="text-[11px] font-bold text-rose-800 dark:text-rose-200">
                                Tiene una comanda abierta: cóbrala antes de eliminarla.
                              </p>
                              <button
                                type="button"
                                onClick={() => setDeleteBlockedId(null)}
                                className="min-h-11 w-full rounded-lg border border-slate-300 py-2 font-bold dark:border-slate-700"
                              >
                                Entendido
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleDeleteElement(selectedEditElement.id)}
                              className="inline-flex w-full items-center justify-center gap-1.5 min-h-12 rounded-xl border border-rose-200 bg-rose-50 py-2.5 font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                            >
                              <Trash2 className="h-4 w-4" /> Eliminar elemento
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </aside>
                )}
              </div>

              {/* Bottom sheet / inspector móvil en Modo Editar */}
              {floorMode === "edit" && accessRole === "manager" && selectedEditElement && (
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:hidden">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={selectedEditElement.label}
                      onChange={(e) => updateTableElement(selectedEditElement.id, { label: e.target.value })}
                      className="w-32 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                    />
                    <div className="flex items-center gap-1.5">
                      {!isStructuralShape(selectedEditElement.shape) && (
                        <div className="flex items-center gap-1 rounded-lg border border-slate-200 min-h-10 px-3 py-1.5 text-sm font-bold dark:border-slate-700">
                          <button type="button" onClick={() => updateTableElement(selectedEditElement.id, (c) => ({ seats: c.seats - 1 }))}>-</button>
                          <span className="px-1">{selectedEditElement.seats} pax</span>
                          <button type="button" onClick={() => updateTableElement(selectedEditElement.id, (c) => ({ seats: c.seats + 1 }))}>+</button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => updateTableElement(selectedEditElement.id, (c) => ({ rotationDeg: c.rotationDeg + 15 }), true)}
                        className="rounded-lg border border-slate-200 min-h-10 px-3 py-1.5 text-sm font-bold dark:border-slate-700"
                      >
                        +15°
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteElement(selectedEditElement.id)}
                        className="rounded-lg bg-rose-600 min-h-10 px-3 py-1.5 text-sm font-bold text-white"
                      >
                        Borrar
                      </button>
                    </div>
                  </div>
                  <div className="mt-3">
                    <ElementStylePanel
                      compact
                      element={selectedEditElement}
                      onChange={(patch, undo) => updateTableElement(selectedEditElement.id, patch, undo)}
                      onDuplicate={() => handleDuplicateElement(selectedEditElement)}
                    />
                  </div>
                  {deleteBlockedId === selectedEditElement.id && (
                    <p className="mt-2 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                      Tiene una comanda abierta: cóbrala antes de eliminarla.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* VISTA COMANDAS (KDS) */}
          {view === "kds" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-1.5">
                  {["all", "bar", "kitchen"].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setKdsStation(st)}
                      className={`rounded-xl min-h-11 px-4 py-2 text-sm font-bold ${
                        kdsStation === st ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"
                      }`}
                    >
                      {st === "all" ? "Todo" : st === "bar" ? "Barra" : "Cocina"}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setKdsOnlyDelayed((v) => !v)}
                    className={`rounded-xl min-h-11 px-4 py-2 text-sm font-bold ${
                      kdsOnlyDelayed ? "bg-amber-500 text-slate-950" : "bg-slate-100 dark:bg-slate-800"
                    }`}
                  >
                    Solo demora
                  </button>
                  <button
                    type="button"
                    onClick={() => setKdsHideReady((v) => !v)}
                    className="rounded-xl bg-slate-100 min-h-11 px-4 py-2 text-sm font-bold dark:bg-slate-800"
                  >
                    {kdsHideReady ? "Ver listas" : "Ocultar listas"}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setKdsLayout((m) => (m === "compact" ? "grid" : "compact"))}
                    className="rounded-xl border border-slate-200 min-h-11 px-4 py-2 text-sm font-bold dark:border-slate-700"
                  >
                    {kdsLayout === "compact" ? "Vista: Rejilla" : "Compacto móvil"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setKdsSound((s) => !s)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 min-h-11 px-4 py-2 text-sm font-bold dark:border-slate-700"
                  >
                    {kdsSound ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                    {kdsSound ? "Sonido ON" : "Sonido OFF"}
                  </button>
                </div>
              </div>

              <div
                className={
                  kdsLayout === "compact"
                    ? "grid grid-cols-1 gap-3"
                    : "grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3"
                }
              >
                {repoTables
                  .filter((t) => (tickets[t.id]?.lines || []).some(isOnKds))
                  .map((t) => {
                    const lines = tickets[t.id]?.lines || [];
                    // Lo que espera a «Marchar» (segundos, postres) y lo anulado no se cocina todavía.
                    const items = lines.filter(
                      (l) =>
                        isOnKds(l) &&
                        (kdsStation === "all" || l.station === kdsStation) &&
                        (!kdsHideReady || l.status !== "ready")
                    );
                    if (items.length === 0) return null;
                    const pending = items.filter((l) => l.status === "sent");
                    // El semáforo cuenta desde lo pendiente más antiguo (desde que se marchó).
                    const starts = (pending.length ? pending : items).map(kitchenStartedAt).filter(Boolean).sort();
                    const sentAt = starts[0] ?? tickets[t.id]?.lastSentAt;
                    const heldCount = lines.filter((l) => isHeld(l) && (kdsStation === "all" || l.station === kdsStation)).reduce((a, l) => a + l.qty, 0);
                    if (kdsOnlyDelayed && (pending.length === 0 || !sentAt || kdsSeverity(sentAt, alertMinutes) === "on_time")) return null;
                    const isExpanded = Boolean(expandedKdsIds[t.id]);
                    return (
                      <div key={t.id} className="rounded-2xl border-2 border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedKdsIds((prev) => ({ ...prev, [t.id]: !prev[t.id] }))}
                            className="min-h-12 flex-1 text-left"
                          >
                            <span className="text-lg font-black">Mesa {t.label}</span>
                            {isExpanded && sentAt && (
                              <span className="ml-2 text-[11px] font-semibold text-slate-500">
                                {new Date(sentAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            )}
                          </button>
                          <ElapsedBadge sentAt={sentAt} warnMinutes={alertMinutes} />
                        </div>
                        <div className="space-y-2">
                          {items.map((l) => (
                            <button
                              key={l.id}
                              type="button"
                              onClick={() => toggleItemReady(l)}
                              className={`flex min-h-14 w-full items-center justify-between rounded-xl border-2 px-4 py-2 text-left text-base transition ${
                                l.status === "ready"
                                  ? "border-emerald-400 bg-emerald-50 line-through opacity-75 dark:border-emerald-800 dark:bg-emerald-950/40"
                                  : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/40"
                              }`}
                            >
                              <span className="min-w-0">
                                <span className="font-extrabold">
                                  {l.qty}× {l.name}
                                  {l.note && <span className="ml-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">({l.note})</span>}
                                </span>
                                {l.modifiers.length > 0 && (
                                  <span className="block text-sm font-bold text-indigo-700 dark:text-indigo-300">{modifiersLabel(l.modifiers)}</span>
                                )}
                                {l.allergens.length > 0 && (
                                  <span className="mt-0.5 block">
                                    <AllergenChips allergens={l.allergens} size="md" />
                                  </span>
                                )}
                              </span>
                              <span className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-black uppercase dark:bg-slate-800">
                                {l.status === "ready" ? "Reabrir" : "Lista"}
                              </span>
                            </button>
                          ))}
                        </div>
                        {heldCount > 0 && (
                          <p className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-sm font-bold text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                            + {heldCount} esperando a que sala diga «Marchar»
                          </p>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* VISTA CAJA */}
          {view === "cash" && accessRole === "manager" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-bold text-slate-500">Efectivo</div>
                  <div className="mt-1 text-xl font-black">{fmtEur(cashSummary.cashCents)}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-bold text-slate-500">Tarjeta</div>
                  <div className="mt-1 text-xl font-black">{fmtEur(cashSummary.cardCents)}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-bold text-slate-500">Propinas</div>
                  <div className="mt-1 text-xl font-black text-emerald-600">{fmtEur(cashSummary.tipsCents)}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-bold text-slate-500">Mesas cerradas</div>
                  <div className="mt-1 text-xl font-black">{cashSummary.closedTables}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white min-h-12 px-5 py-2.5 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
                >
                  <Download className="h-4 w-4" /> Descargar CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTipSplitMode(restaurant?.tipSplitMode ?? "hours");
                    setCloseShiftConfirm(true);
                  }}
                  className="rounded-xl bg-emerald-600 min-h-12 px-5 py-2.5 text-sm font-bold text-white"
                >
                  Cerrar turno y repartir propinas
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-100 px-4 py-3 text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:border-slate-800">
                  Cobros del turno
                </div>
                {payments.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-500">Aún no hay cobros en este turno.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {payments.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 min-h-14 px-4 py-2 text-sm">
                        <div className="flex items-center gap-2">
                          {p.method === "cash" ? <Banknote className="h-4 w-4 text-emerald-600" /> : p.method === "card" ? <CreditCard className="h-4 w-4 text-indigo-600" /> : <Wallet className="h-4 w-4 text-amber-600" />}
                          <span className="font-bold">Mesa {p.tableLabel}</span>
                          <span className="text-slate-500">
                            {new Date(p.paidAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="font-black">{fmtEur(p.totalCents)}</span>
                          {p.tipCents > 0 && <span className="ml-2 text-emerald-600">+{fmtEur(p.tipCents)} propina</span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* VISTA PEDIDOS (solo gerente): histórico y reimpresión de tickets */}
          {view === "orders" && accessRole === "manager" && <OrderHistory restaurant={restaurant} staff={staff} />}
          {view === "stats" && accessRole === "manager" && <StatsPanel staff={staff} />}
          {view === "reservations" && (accessRole === "manager" || accessRole === "waiter") && (
            <ReservationsPanel tables={repoTables} onToast={showToast} />
          )}

          {/* VISTA AJUSTES (solo gerente) */}
          {view === "settings" && accessRole === "manager" && <SettingsPanel onToast={showToast} onTableQr={() => setShowTableQr(true)} />}

          {/* VISTA CARTA (solo gerente) */}
          {view === "menu" && accessRole === "manager" && <MenuEditor onToast={showToast} />}

          {/* VISTA EQUIPO */}
          {view === "team" && accessRole === "manager" && (
            <div className="space-y-4">
              <TeamPanel onToast={showToast} onOpenKiosk={() => setShowKiosk(true)} />


              <DeviceAccessPanel onToast={showToast} onPrintSheet={() => setShowQrSheet(true)} />
            </div>
          )}
        </main>

        {preBillOpen && activeTable && (
          <ReceiptDialog
            data={buildReceipt({
              kind: "prebill",
              restaurantName: restaurant?.name ?? "",
              tableLabel: activeTable.label,
              waiterName: activeStaff?.fullName ?? null,
              at: new Date().toISOString(),
              lines: activeLines,
              payment: null,
              reference: null,
              discountPct: activeTicket?.discountPct ?? 0,
              paidBeforeCents: activeTicket?.paidCents ?? 0,
            })}
            onClose={() => setPreBillOpen(false)}
          />
        )}

        {/* DRAWER MESA */}
        {activeTable && !checkoutOpen && (
          <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50" onClick={() => setActiveTableId(null)}>
            <div className="flex h-full w-full max-w-md flex-col bg-white p-4 shadow-2xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <h2 className="text-lg font-extrabold">Mesa {activeTable.label}</h2>
                  <p className="text-xs text-slate-500">{STATUS_META[activeTable.status]?.label}</p>
                </div>
                <button type="button" onClick={() => setActiveTableId(null)} className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-3 flex gap-1.5">
                {["free", "occupied", "bill_requested", "cleaning"].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTableStatus(activeTable.id, st)}
                    className={`flex-1 rounded-lg min-h-12 py-2 text-sm font-bold ${
                      activeTable.status === st ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"
                    }`}
                  >
                    {STATUS_META[st].label}
                  </button>
                ))}
              </div>

              <div className="mt-3 flex gap-1">
                {[["drinks", "Bebidas"], ["tapas", "Tapas"], ["food", "Platos"]].map(([c, label]) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    className={`rounded-lg min-h-11 px-4 py-2 text-sm font-bold ${
                      category === c ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1" aria-label="Nota para el próximo producto">
                {QUICK_NOTES[category]?.map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={pendingNote === n}
                    onClick={() => setPendingNote(pendingNote === n ? null : n)}
                    className={`min-h-11 shrink-0 rounded-full border px-3.5 text-sm font-bold ${
                      pendingNote === n
                        ? "border-amber-500 bg-amber-400 text-slate-950"
                        : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                    }`}
                  >
                    {n}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCustomNoteOpen((o) => !o)}
                  className="min-h-11 shrink-0 rounded-full border border-slate-300 px-3.5 text-sm font-bold dark:border-slate-600"
                >
                  Otra nota…
                </button>
              </div>
              {customNoteOpen && (
                <input
                  autoFocus
                  maxLength={60}
                  placeholder="Escribe la nota y toca el producto"
                  value={pendingNote ?? ""}
                  onChange={(e) => setPendingNote(e.target.value || null)}
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-amber-300 px-3 text-base dark:border-amber-800 dark:bg-slate-800"
                  aria-label="Nota libre"
                />
              )}
              {pendingNote && (
                <p className="mt-1.5 rounded-xl bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                  Toca el producto: irá con «{pendingNote}»
                </p>
              )}

              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {menuItems.filter((m) => m.category === category).length === 0 && (
                  <p className="col-span-2 py-2 text-center text-xs text-slate-500">No hay productos disponibles en esta categoría.</p>
                )}
                {menuItems.filter((m) => m.category === category).map((item) => {
                  const optionalOnly = item.modifierGroups.length > 0 && item.modifierGroups.every((g) => g.min === 0);
                  return (
                    <div key={item.id} className="flex min-h-16 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => addMenuItemToTable(activeTable.id, item)}
                        className="min-w-0 flex-1 p-3 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <div className="font-bold">
                          {item.name}
                          {item.modifierGroups.some((g) => g.min > 0) && <span className="ml-1 text-indigo-600 dark:text-indigo-300" aria-label="elige opciones">›</span>}
                        </div>
                        <div className="text-xs text-slate-500">{fmtEur(item.priceCents)}</div>
                        <AllergenChips allergens={item.allergens} />
                      </button>
                      {optionalOnly && (
                        <button
                          type="button"
                          onClick={() => addMenuItemToTable(activeTable.id, item, undefined, true)}
                          aria-label={`Opciones de ${item.name}`}
                          className="w-14 shrink-0 border-l border-slate-200 bg-indigo-50 text-xs font-extrabold text-indigo-800 dark:border-slate-700 dark:bg-indigo-950/50 dark:text-indigo-200"
                        >
                          Opciones
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <TicketLines
                tableId={activeTable.id}
                ticket={activeTicket}
                isManager={accessRole === "manager"}
                onChangeQty={changeDraftQty}
                onToast={showToast}
              />

              <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                {hasKitchenDisplay && draftCount > 0 && activeHasLines && (
                  <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">Envía la comanda antes de cobrar.</p>
                )}
                <div className="flex items-center justify-between text-sm font-extrabold">
                  <span>{activeTicket?.paidCents ? "Queda por cobrar" : "Total"}</span>
                  <span>{fmtEur(activeSubtotal)}</span>
                </div>
                <button
                  type="button"
                  disabled={!activeHasLines}
                  onClick={() => setPreBillOpen(true)}
                  className="w-full rounded-xl border border-slate-200 min-h-14 py-3 text-base font-extrabold hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Pre-cuenta (imprimir)
                </button>
                <div className="flex gap-2">
                  {draftCount > 0 && (
                    <button
                      type="button"
                      onClick={() => sendDraftToKds(activeTable.id)}
                      className="flex-1 rounded-xl bg-amber-500 min-h-14 py-3 text-base font-extrabold text-slate-950 hover:bg-amber-400"
                    >
                      Enviar ({draftCount})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!activeHasLines || (hasKitchenDisplay && draftCount > 0)}
                    onClick={openCheckout}
                    className="flex-1 rounded-xl bg-emerald-600 min-h-14 py-3 text-base font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40"
                  >
                    Cobrar {fmtEur(activeSubtotal)}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {pickerItem && activeTable && (
          <ModifierPicker
            item={pickerItem}
            note={pendingNote}
            onCancel={() => setPickerItem(null)}
            onConfirm={(modifiers, course) => void addMenuItemToTable(activeTable.id, pickerItem, { modifiers, course })}
          />
        )}

        {/* MODAL COBRO */}
        {checkoutOpen && activeTable && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setCheckoutOpen(false)}>
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <h3 className="text-base font-extrabold">Cobrar Mesa {activeTable.label} · {fmtEur(checkoutAmount)}</h3>
                <button type="button" onClick={() => setCheckoutOpen(false)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-4 max-h-[75vh] space-y-3 overflow-y-auto">
                {activeTicket && <SplitBill ticket={activeTicket} onChange={setSplitChoice} />}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayMethod("card")}
                    className={`flex items-center justify-center gap-1 rounded-xl border min-h-14 py-3 text-base font-bold ${payMethod === "card" ? "border-slate-900 bg-slate-900 text-white dark:border-indigo-500 dark:bg-indigo-600" : "border-slate-200 dark:border-slate-700"}`}
                  >
                    <CreditCard className="h-3.5 w-3.5" /> Tarjeta
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod("cash")}
                    className={`flex items-center justify-center gap-1 rounded-xl border min-h-14 py-3 text-base font-bold ${payMethod === "cash" ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-200 dark:border-slate-700"}`}
                  >
                    <Banknote className="h-3.5 w-3.5" /> Efectivo
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod("mixed")}
                    className={`flex items-center justify-center gap-1 rounded-xl border min-h-14 py-3 text-base font-bold ${payMethod === "mixed" ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 dark:border-slate-700"}`}
                  >
                    <Wallet className="h-3.5 w-3.5" /> Mixto
                  </button>
                </div>

                {/* Propina en euros (€) */}
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                  <label htmlFor="modal-tip-eur" className="text-xs font-bold">
                    Propina (€)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="modal-tip-eur"
                      type="number"
                      min="0"
                      step="0.50"
                      value={tipEurInput}
                      onChange={(e) => setTipEurInput(e.target.value)}
                      className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
                    />
                    <span className="text-xs font-extrabold text-slate-500">€</span>
                  </div>
                </div>

                {payMethod === "cash" && (
                  <div className="space-y-1.5 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                    <label className="block text-[11px] font-bold text-slate-500">Entregado en efectivo (€)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.50"
                      value={cashReceivedEur}
                      onChange={(e) => setCashReceivedEur(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-right text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                    />
                    {remainingCents > 0 ? (
                      <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                        Restante por pagar: {fmtEur(remainingCents)}
                      </p>
                    ) : (
                      <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        Cubierto · Cambio en efectivo: {fmtEur(changeCents)}
                      </p>
                    )}
                  </div>
                )}

                {payMethod === "mixed" && (
                  <div className="space-y-2.5 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Tarjeta (€)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.50"
                          value={cardEurInput}
                          onChange={(e) => setCardEurInput(e.target.value)}
                          placeholder="20.00"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-500">Efectivo (€)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.50"
                          value={cashReceivedEur}
                          onChange={(e) => setCashReceivedEur(e.target.value)}
                          placeholder="0.00"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/70">
                      {remainingCents > 0 ? (
                        <>
                          <span className="font-bold text-amber-700 dark:text-amber-300">Restante por pagar</span>
                          <span className="text-sm font-black text-amber-700 dark:text-amber-300">{fmtEur(remainingCents)}</span>
                        </>
                      ) : (
                        <>
                          <span className="font-bold text-emerald-700 dark:text-emerald-300">Cubierto · Cambio en efectivo</span>
                          <span className="text-sm font-black text-emerald-700 dark:text-emerald-300">{fmtEur(changeCents)}</span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 text-base font-extrabold">
                  <span>Total (propina {fmtEur(tipCentsPreview)})</span>
                  <span>{fmtEur(totalPreview)}</span>
                </div>
                <button
                  type="button"
                  disabled={!isPaymentSettled}
                  onClick={confirmCheckout}
                  className="min-h-14 w-full rounded-xl bg-emerald-600 py-3 text-base font-extrabold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {splitChoice?.part && checkoutAmount < activeSubtotal ? `Cobrar ${fmtEur(checkoutAmount)}` : "Cobrar y pasar a limpieza"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL CIERRE DE TURNO / REPARTO DE PROPINAS */}
        {closeShiftConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setCloseShiftConfirm(false)}>
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-base font-extrabold">Reparto de propinas ({fmtEur(cashSummary.tipsCents)})</h3>
              <div className="mt-3 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setTipSplitMode("hours")}
                  className={`min-h-12 flex-1 rounded-xl py-2 text-sm font-bold ${tipSplitMode === "hours" ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"}`}
                >
                  Por horas
                </button>
                <button
                  type="button"
                  onClick={() => setTipSplitMode("weight")}
                  className={`min-h-12 flex-1 rounded-xl py-2 text-sm font-bold ${tipSplitMode === "weight" ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"}`}
                >
                  Por peso
                </button>
                <button
                  type="button"
                  onClick={() => setTipSplitMode("equal")}
                  className={`min-h-12 flex-1 rounded-xl py-2 text-sm font-bold ${tipSplitMode === "equal" ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"}`}
                >
                  Partes iguales
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {tipDistribution.map((s) => (
                  <div key={s.id} className="flex justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700">
                    <span className="font-bold">{s.fullName}</span>
                    <span className="font-black text-emerald-600">{fmtEur(s.shareCents)}</span>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={confirmCloseShift}
                className="mt-4 w-full rounded-xl bg-emerald-600 min-h-14 py-3 text-base font-bold text-white"
              >
                Confirmar cierre de turno
              </button>
            </div>
          </div>
        )}

        {/* MODAL BLOQUEO PIN */}
        {pinLocked && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
            <div className="w-full max-w-xs space-y-3 rounded-3xl bg-white p-5 text-center shadow-2xl dark:bg-slate-900">
              <KeyRound className="mx-auto h-6 w-6 text-emerald-600" />
              <h3 className="text-base font-extrabold">
                {enteredViaDevice && deviceSession?.role === "manager" ? "Desbloquear gerente" : "Cambiar de camarero"}
              </h3>
              <p className="text-xs text-slate-500">
                {production
                  ? enteredViaDevice && deviceSession?.role === "manager"
                    ? "Solo PIN de gerente"
                    : "Teclea tu PIN de 4 dígitos"
                  : enteredViaDevice && deviceSession?.role === "manager"
                    ? "Solo PIN de gerente · demo: 4567"
                    : "Demo: 1234 · 2345 · 3456 · 4567"}
              </p>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-center text-2xl font-black tracking-[0.5em] dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={() => handlePinVerify(pinInput)}
                className="w-full rounded-xl bg-slate-900 min-h-14 py-3 text-base font-bold text-white dark:bg-emerald-500 dark:text-slate-950"
              >
                Entrar
              </button>
            </div>
          </div>
        )}

        {toast && (
          <div data-testid="toast" role="status" className="pointer-events-none fixed left-1/2 top-3 z-[70] max-w-[90vw] -translate-x-1/2 rounded-2xl bg-slate-900 px-5 py-3 text-center text-sm font-bold text-white shadow-lg dark:bg-emerald-500 dark:text-slate-950">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}