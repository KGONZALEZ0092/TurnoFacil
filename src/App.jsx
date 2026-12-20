import React, { useState, useMemo, useEffect, useCallback, useRef, memo } from "react";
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
  Coffee,
  Play,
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
} from "lucide-react";

const MENU_ITEMS = [
  { id: "d1", name: "Caña Estrella", cat: "drinks", priceCents: 260, station: "bar" },
  { id: "d2", name: "Copa Rioja", cat: "drinks", priceCents: 380, station: "bar" },
  { id: "d3", name: "Refresco", cat: "drinks", priceCents: 280, station: "bar" },
  { id: "d4", name: "Café Solo", cat: "drinks", priceCents: 160, station: "bar" },
  { id: "f1", name: "Patatas Bravas", cat: "food", priceCents: 750, station: "kitchen" },
  { id: "f2", name: "Croquetas (6u)", cat: "food", priceCents: 900, station: "kitchen" },
  { id: "f3", name: "Tortilla Española", cat: "food", priceCents: 650, station: "kitchen" },
  { id: "f4", name: "Pulpo a la Gallega", cat: "food", priceCents: 1650, station: "kitchen" },
];

const INITIAL_ZONES = [
  { id: "salon", name: "Salón Interior" },
  { id: "terraza", name: "Terraza" },
];

const INITIAL_TABLES = [
  { id: "m1", zoneId: "salon", label: "M1", shape: "square", style: "standard", seats: 4, xPct: 8, yPct: 12, wPct: 16, hPct: 18, rot: 0, status: "occupied" },
  { id: "m2", zoneId: "salon", label: "M2", shape: "round", style: "wood", seats: 4, xPct: 30, yPct: 12, wPct: 15, hPct: 19, rot: 0, status: "bill_requested" },
  { id: "m3", zoneId: "salon", label: "M3", shape: "square", style: "standard", seats: 2, xPct: 52, yPct: 12, wPct: 13, hPct: 17, rot: 0, status: "free" },
  { id: "m4", zoneId: "salon", label: "M4", shape: "rect", style: "standard", seats: 6, xPct: 8, yPct: 44, wPct: 22, hPct: 17, rot: 0, status: "free" },
  { id: "m5", zoneId: "salon", label: "M5", shape: "square", style: "contrast", seats: 4, xPct: 36, yPct: 44, wPct: 16, hPct: 18, rot: 0, status: "free" },
  { id: "b1", zoneId: "salon", label: "Barra Principal", shape: "bar", style: "wood", seats: 5, xPct: 68, yPct: 16, wPct: 24, hPct: 11, rot: 90, status: "occupied" },
  { id: "c1", zoneId: "salon", label: "Columna", shape: "column", style: "contrast", seats: 0, xPct: 58, yPct: 50, wPct: 8, hPct: 11, rot: 0, status: "free" },
  { id: "w1", zoneId: "salon", label: "Pared", shape: "wall", style: "standard", seats: 0, xPct: 8, yPct: 78, wPct: 56, hPct: 4, rot: 0, status: "free" },
  { id: "t1", zoneId: "terraza", label: "T1", shape: "round", style: "wood", seats: 4, xPct: 12, yPct: 18, wPct: 16, hPct: 20, rot: 0, status: "occupied" },
  { id: "t2", zoneId: "terraza", label: "T2", shape: "rect", style: "standard", seats: 6, xPct: 36, yPct: 18, wPct: 24, hPct: 18, rot: 0, status: "cleaning" },
  { id: "bt1", zoneId: "terraza", label: "Barra Terraza", shape: "bar", style: "wood", seats: 4, xPct: 14, yPct: 58, wPct: 34, hPct: 11, rot: 0, status: "free" },
];

const SHAPE_OPTIONS = [
  { id: "square", label: "Cuadrada", defaultSeats: 4, defaultW: 16, defaultH: 18 },
  { id: "rect", label: "Rectangular", defaultSeats: 6, defaultW: 22, defaultH: 17 },
  { id: "round", label: "Redonda", defaultSeats: 4, defaultW: 16, defaultH: 20 },
  { id: "bar", label: "Barra", defaultSeats: 5, defaultW: 28, defaultH: 11 },
  { id: "wall", label: "Pared", defaultSeats: 0, defaultW: 36, defaultH: 4 },
  { id: "column", label: "Columna", defaultSeats: 0, defaultW: 8, defaultH: 11 },
];

const STYLE_OPTIONS = [
  { id: "standard", label: "Estándar" },
  { id: "wood", label: "Madera" },
  { id: "contrast", label: "Alto contraste" },
];

const SIZE_PRESETS = [
  { id: "sm", label: "Pequeña", wPct: 12, hPct: 15 },
  { id: "md", label: "Media", wPct: 17, hPct: 19 },
  { id: "lg", label: "Grande", wPct: 25, hPct: 22 },
];

const isStructuralShape = (shape) => shape === "wall" || shape === "column";

const getStyleClasses = (style) => {
  if (style === "wood") {
    return "bg-amber-100/90 border-amber-700/70 text-amber-950 dark:bg-amber-950/60 dark:border-amber-500/70 dark:text-amber-100";
  }
  if (style === "contrast") {
    return "bg-slate-800 border-slate-950 text-white dark:bg-slate-100 dark:border-white dark:text-slate-950";
  }
  return "";
};

const clampPct = (val, min, max) => Math.max(min, Math.min(max, Number(val) || min));

const INITIAL_STAFF = [
  { id: "s1", fullName: "Carlos (Sala)", role: "waiter", pin: "1234", hoursWorked: 6.5, weight: 1.0 },
  { id: "s2", fullName: "Elena (Cocina)", role: "kitchen", pin: "2345", hoursWorked: 6.0, weight: 1.0 },
  { id: "s3", fullName: "Marta (Barra)", role: "waiter", pin: "3456", hoursWorked: 5.0, weight: 1.0 },
  { id: "s4", fullName: "Diego (Gerente)", role: "manager", pin: "4567", hoursWorked: 7.0, weight: 1.1 },
];

const createInitialTickets = () => ({
  m1: {
    lastSentAt: new Date(Date.now() - 18 * 60000).toISOString(),
    lines: [
      { id: "l1", name: "Caña Estrella", priceCents: 260, qty: 2, station: "bar", status: "sent", readyAt: null },
      { id: "l2", name: "Patatas Bravas", priceCents: 750, qty: 1, station: "kitchen", status: "sent", readyAt: null },
    ],
  },
  m2: {
    lastSentAt: new Date(Date.now() - 9 * 60000).toISOString(),
    lines: [
      { id: "l3", name: "Copa Rioja", priceCents: 380, qty: 3, station: "bar", status: "sent", readyAt: new Date().toISOString() },
      { id: "l4", name: "Croquetas (6u)", priceCents: 900, qty: 1, station: "kitchen", status: "sent", readyAt: null },
    ],
  },
  b1: {
    lastSentAt: new Date(Date.now() - 14 * 60000).toISOString(),
    lines: [
      { id: "l5", name: "Café Solo", priceCents: 160, qty: 2, station: "bar", status: "sent", readyAt: null },
    ],
  },
  t1: {
    lastSentAt: new Date(Date.now() - 5 * 60000).toISOString(),
    lines: [
      { id: "l6", name: "Tortilla Española", priceCents: 650, qty: 1, station: "kitchen", status: "sent", readyAt: null },
    ],
  },
});

const createInitialPayments = () => [
  {
    id: "pay_1",
    tableLabel: "M2",
    method: "card",
    subtotalCents: 2450,
    tipCents: 200,
    cardCents: 2650,
    cashCents: 0,
    totalCents: 2650,
    paidAt: new Date(Date.now() - 45 * 60000).toISOString(),
  },
  {
    id: "pay_2",
    tableLabel: "T2",
    method: "cash",
    subtotalCents: 1800,
    tipCents: 100,
    cardCents: 0,
    cashCents: 1900,
    totalCents: 1900,
    paidAt: new Date(Date.now() - 25 * 60000).toISOString(),
  },
];

const INITIAL_DEVICES = [
  { id: "dev_1", label: "Móvil Sala (Carlos)", role: "waiter", online: true, battery: 78, charging: false, lastSeen: "Ahora", revoked: false },
  { id: "dev_2", label: "Tablet Cocina", role: "kitchen", online: true, battery: 92, charging: true, lastSeen: "Ahora", revoked: false },
  { id: "dev_3", label: "Móvil Terraza", role: "waiter", online: true, battery: 19, charging: false, lastSeen: "Hace 2m", revoked: false },
];

const STATUS_META = {
  free: { label: "Libre", bg: "bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-700 dark:text-emerald-200" },
  occupied: { label: "Ocupada", bg: "bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/40 dark:border-amber-700 dark:text-amber-200" },
  bill_requested: { label: "Cuenta", bg: "bg-indigo-50 border-indigo-400 text-indigo-900 dark:bg-indigo-950/50 dark:border-indigo-700 dark:text-indigo-200" },
  cleaning: { label: "Limpieza", bg: "bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/40 dark:border-rose-700 dark:text-rose-200" },
};

const fmtEur = (cents) => `${((cents || 0) / 100).toFixed(2).replace(".", ",")} €`;

const parseEurToCents = (raw) => {
  const parsed = Number(String(raw ?? "").replace(",", ".").trim());
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
};

function SimpleQrSvg({ value, size = 124 }) {
  const cells = 21;
  const seed = Array.from(value).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const isFinder = (r, c) => {
    const inCorner = (rr, cc) => rr >= 0 && rr < 7 && cc >= 0 && cc < 7;
    if (inCorner(r, c) || inCorner(r, c - (cells - 7)) || inCorner(r - (cells - 7), c)) {
      const lr = r >= cells - 7 ? r - (cells - 7) : r;
      const lc = c >= cells - 7 ? c - (cells - 7) : c;
      return lr === 0 || lr === 6 || lc === 0 || lc === 6 || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
    }
    return null;
  };
  const rects = [];
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const f = isFinder(r, c);
      const dark = f !== null ? f : (((seed ^ (r * 197 + c * 97 + r * c * 13)) >>> ((r + c) % 16)) & 1) === 1;
      if (dark) rects.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} />);
    }
  }
  return (
    <svg width={size} height={size} viewBox={`-1 -1 ${cells + 2} ${cells + 2}`} className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-900">
      <rect x={-1} y={-1} width={cells + 2} height={cells + 2} fill="#fff" />
      <g fill="currentColor">{rects}</g>
    </svg>
  );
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
  const cls =
    mins >= warnMinutes + 7
      ? "bg-rose-600 text-white"
      : mins >= warnMinutes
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

  if (shape === "round") {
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

export default function App() {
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

  // Sesión y roles
  const [barName, setBarName] = useState("Bar La Esquina");
  const [accessRole, setAccessRole] = useState(null); // null | 'waiter' | 'kitchen' | 'manager'
  const [pinLocked, setPinLocked] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [activeStaff, setActiveStaff] = useState(INITIAL_STAFF[0]);
  const [isPaused, setIsPaused] = useState(false);
  const [view, setView] = useState("floor"); // 'floor' | 'kds' | 'cash' | 'team'
  const [dataSource, setDataSource] = useState("demo"); // 'demo' | 'supabase'
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [pendingOps, setPendingOps] = useState([]);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  const enqueueOp = useCallback((type, payload) => {
    setPendingOps((prev) => [...prev, { id: Date.now(), type, payload }]);
  }, []);

  // Plano y zonas
  const [zoneId, setZoneId] = useState("salon");
  const [floorMode, setFloorMode] = useState("service"); // 'service' | 'edit'
  const [tables, setTables] = useState(INITIAL_TABLES);
  const [savedTablesSnapshot, setSavedTablesSnapshot] = useState(INITIAL_TABLES);
  const [tableHistory, setTableHistory] = useState([]);
  const [selectedEditId, setSelectedEditId] = useState(null);
  const [showSeats, setShowSeats] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [deleteConfirmTableId, setDeleteConfirmTableId] = useState(null);
  const [hasUnsavedFloor, setHasUnsavedFloor] = useState(false);
  const [activeTableId, setActiveTableId] = useState(null);
  const [groupSelectIds, setGroupSelectIds] = useState([]);
  const [tableGroups, setTableGroups] = useState([]);

  // Comandas y cobro
  const [category, setCategory] = useState("drinks");
  const [tickets, setTickets] = useState(createInitialTickets);
  const [confirmingLineId, setConfirmingLineId] = useState(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payMethod, setPayMethod] = useState("card"); // 'card' | 'cash' | 'mixed'
  const [tipEurInput, setTipEurInput] = useState("0.00");
  const [cardEurInput, setCardEurInput] = useState("0.00");
  const [cashReceivedEur, setCashReceivedEur] = useState("0.00");
  const [payments, setPayments] = useState(createInitialPayments);
  const [tipSplitMode, setTipSplitMode] = useState("hours");
  const [closeShiftConfirm, setCloseShiftConfirm] = useState(false);
  const [closedShifts, setClosedShifts] = useState([]);

  // KDS / Comandas
  const [kdsStation, setKdsStation] = useState("all");
  const [kdsOnlyDelayed, setKdsOnlyDelayed] = useState(false);
  const [kdsWarnMin, setKdsWarnMin] = useState(12);
  const [kdsHideReady, setKdsHideReady] = useState(false);
  const [kdsSound, setKdsSound] = useState(true);
  const [kdsLayout, setKdsLayout] = useState("auto"); // 'auto' | 'compact' | 'grid'
  const [expandedKdsIds, setExpandedKdsIds] = useState({});
  const [hasKitchenDisplay, setHasKitchenDisplay] = useState(true);

  // Equipo y dispositivos
  const [staff] = useState(INITIAL_STAFF);
  const [devices, setDevices] = useState(INITIAL_DEVICES);
  const [qrLinks, setQrLinks] = useState([
    { id: "qr_1", label: "Demo Sala", role: "waiter", code: "TF-DEMO-2026", revoked: false },
  ]);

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

  const activeSubtotal = useMemo(
    () => activeLines.reduce((acc, l) => acc + l.priceCents * l.qty, 0),
    [activeLines]
  );

  const draftCount = useMemo(
    () => activeLines.filter((l) => l.status === "draft").reduce((acc, l) => acc + l.qty, 0),
    [activeLines]
  );

  const cashSummary = useMemo(() => {
    const cashCents = payments.reduce((a, p) => a + (p.cashCents || 0), 0);
    const cardCents = payments.reduce((a, p) => a + (p.cardCents || 0), 0);
    const tipsCents = payments.reduce((a, p) => a + (p.tipCents || 0), 0);
    return { cashCents, cardCents, tipsCents, closedTables: payments.length };
  }, [payments]);

  const tipCentsPreview = useMemo(() => parseEurToCents(tipEurInput), [tipEurInput]);
  const totalPreview = activeSubtotal + tipCentsPreview;
  const cardCentsPreview = parseEurToCents(cardEurInput);
  const cashGivenCentsPreview = parseEurToCents(cashReceivedEur);

  const { remainingCents, changeCents, isPaymentSettled } = useMemo(() => {
    if (payMethod === "card") {
      return { remainingCents: 0, changeCents: 0, isPaymentSettled: totalPreview > 0 };
    }
    if (payMethod === "cash") {
      const rem = Math.max(0, totalPreview - cashGivenCentsPreview);
      const chg = Math.max(0, cashGivenCentsPreview - totalPreview);
      return { remainingCents: rem, changeCents: chg, isPaymentSettled: rem === 0 && totalPreview > 0 };
    }
    const paid = cardCentsPreview + cashGivenCentsPreview;
    const rem = Math.max(0, totalPreview - paid);
    const chg = Math.max(0, paid - totalPreview);
    return { remainingCents: rem, changeCents: chg, isPaymentSettled: rem === 0 && totalPreview > 0 };
  }, [payMethod, totalPreview, cardCentsPreview, cashGivenCentsPreview]);

  const enterRole = useCallback(
    (role) => {
      const member = staff.find((s) => s.role === role) || staff[0];
      setAccessRole(role);
      setActiveStaff(member);
      setPinLocked(false);
      setPinInput("");
      setFloorMode("service");
      setSelectedEditId(null);
      setView(role === "kitchen" ? "kds" : "floor");
      showToast(`Entrada fichada · ${member.fullName}`);
    },
    [staff, showToast]
  );

  const handlePinVerify = useCallback(
    (pin) => {
      const member = staff.find((s) => s.pin === pin);
      if (!member) {
        showToast("PIN no válido");
        return;
      }
      setActiveStaff(member);
      setAccessRole(member.role);
      setPinLocked(false);
      setPinInput("");
      showToast(`Turno activo · ${member.fullName}`);
    },
    [staff, showToast]
  );

  const setTableStatus = useCallback((tableId, status) => {
    setTables((prev) => prev.map((t) => (t.id === tableId ? { ...t, status } : t)));
  }, []);

  const addMenuItemToTable = useCallback((tableId, item) => {
    setTickets((prev) => {
      const cur = prev[tableId] || { lastSentAt: null, lines: [] };
      const existing = cur.lines.find((l) => l.name === item.name && l.status === "draft");
      const lines = existing
        ? cur.lines.map((l) => (l.id === existing.id ? { ...l, qty: l.qty + 1 } : l))
        : [
            ...cur.lines,
            {
              id: `ln_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: item.name,
              priceCents: item.priceCents,
              qty: 1,
              station: item.station,
              status: "draft",
              readyAt: null,
            },
          ];
      return { ...prev, [tableId]: { ...cur, lines } };
    });
    setTables((prev) => prev.map((t) => (t.id === tableId && t.status === "free" ? { ...t, status: "occupied" } : t)));
  }, []);

  const sendDraftToKds = useCallback(
    (tableId) => {
      setTickets((prev) => {
        const cur = prev[tableId];
        if (!cur) return prev;
        return {
          ...prev,
          [tableId]: {
            lastSentAt: new Date().toISOString(),
            lines: cur.lines.map((l) => (l.status === "draft" ? { ...l, status: "sent" } : l)),
          },
        };
      });
      showToast("Comanda enviada");
    },
    [showToast]
  );

  const confirmCheckout = useCallback(() => {
    if (!activeTable || !isPaymentSettled) return;
    const effectiveCard = payMethod === "card" ? totalPreview : payMethod === "mixed" ? cardCentsPreview : 0;
    const effectiveCash =
      payMethod === "cash"
        ? totalPreview
        : payMethod === "mixed"
          ? Math.max(0, totalPreview - effectiveCard)
          : 0;

    setPayments((prev) => [
      {
        id: `pay_${Date.now()}`,
        tableLabel: activeTable.label,
        method: payMethod,
        subtotalCents: activeSubtotal,
        tipCents: tipCentsPreview,
        cardCents: effectiveCard,
        cashCents: effectiveCash,
        totalCents: totalPreview,
        paidAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    setTickets((prev) => ({ ...prev, [activeTable.id]: { lastSentAt: null, lines: [] } }));
    setTableGroups((prev) => prev.filter((g) => !g.memberIds.includes(activeTable.id)));
    setTables((prev) => prev.map((t) => (t.id === activeTable.id ? { ...t, status: "cleaning" } : t)));
    setCheckoutOpen(false);
    setActiveTableId(null);
    showToast(`Mesa ${activeTable.label} cobrada · Limpieza`);
  }, [activeTable, isPaymentSettled, payMethod, totalPreview, cardCentsPreview, activeSubtotal, tipCentsPreview, showToast]);

  // Undo del plano
  const pushUndo = useCallback((snapshot) => {
    setTableHistory((prev) => [...prev.slice(-19), snapshot]);
  }, []);

  const handleUndo = useCallback(() => {
    setTableHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setTables(last);
      setHasUnsavedFloor(true);
      showToast("Cambio deshecho");
      return prev.slice(0, -1);
    });
  }, [showToast]);

  const updateTableElement = useCallback(
    (id, updater, recordUndo = false) => {
      setTables((prev) => {
        if (recordUndo) {
          setTableHistory((h) => [...h.slice(-19), prev]);
        }
        return prev.map((t) => {
          if (t.id !== id) return t;
          const patch = typeof updater === "function" ? updater(t) : updater;
          const next = { ...t, ...patch };
          next.wPct = clampPct(next.wPct, 5, 65);
          next.hPct = clampPct(next.hPct, 4, 55);
          next.xPct = clampPct(next.xPct, 1, Math.max(1, 99 - next.wPct));
          next.yPct = clampPct(next.yPct, 1, Math.max(1, 99 - next.hPct));
          next.seats = Math.max(0, Math.min(20, Math.round(Number(next.seats) || 0)));
          next.rot = ((Number(next.rot) || 0) % 360 + 360) % 360;
          return next;
        });
      });
      setHasUnsavedFloor(true);
    },
    []
  );

  const handleSaveFloorLayout = useCallback(() => {
    setSavedTablesSnapshot(tables);
    setHasUnsavedFloor(false);
    if (dataSource === "supabase" && simulateOffline) {
      enqueueOp("save_floor_layout", { zoneId, count: tables.length });
      showToast("Plano guardado en cola offline");
    } else {
      showToast("Plano guardado");
    }
  }, [tables, dataSource, simulateOffline, enqueueOp, zoneId, showToast]);

  const handleDeleteElement = useCallback(
    (tableId) => {
      const target = tables.find((t) => t.id === tableId);
      if (!target) return;
      const openLines = (tickets[tableId]?.lines || []).filter((l) => l.status === "sent" || l.status === "draft");
      if (openLines.length > 0 && deleteConfirmTableId !== tableId) {
        setDeleteConfirmTableId(tableId);
        return;
      }
      pushUndo(tables);
      setTables((prev) => prev.filter((t) => t.id !== tableId));
      setSelectedEditId((cur) => (cur === tableId ? null : cur));
      setDeleteConfirmTableId(null);
      setHasUnsavedFloor(true);
      showToast(`${target.label} eliminado del plano`);
    },
    [tables, tickets, deleteConfirmTableId, pushUndo, showToast]
  );

  const tipDistribution = useMemo(() => {
    const total = cashSummary.tipsCents;
    const weights = staff.map((s) => (tipSplitMode === "equal" ? 1 : s.hoursWorked * s.weight));
    const sumW = weights.reduce((a, b) => a + b, 0) || 1;
    let used = 0;
    return staff.map((s, idx) => {
      const share = idx === staff.length - 1 ? Math.max(0, total - used) : Math.round((total * weights[idx]) / sumW);
      used += share;
      return { ...s, shareCents: share };
    });
  }, [staff, cashSummary.tipsCents, tipSplitMode]);

  // Unión de mesas
  const handleCreateGroup = () => {
    if (groupSelectIds.length < 2) return;
    const selected = tables.filter((t) => groupSelectIds.includes(t.id));
    const label = selected.map((t) => t.label).join("+");
    setTableGroups((prev) => [...prev, { id: `grp_${Date.now()}`, label, memberIds: groupSelectIds }]);
    setGroupSelectIds([]);
    showToast(`Mesas unidas: ${label}`);
  };

  // Añadir nueva mesa en modo editar plano
  const handleAddTable = () => {
    if (floorMode !== "edit" || accessRole !== "manager") return;
    pushUndo(tables);
    const prefix = zoneId === "terraza" ? "T" : "M";
    const zoneTables = tables.filter((t) => t.zoneId === zoneId);
    const usedNums = new Set(
      zoneTables
        .map((t) => {
          const m = t.label.match(new RegExp(`^${prefix}(\\d+)$`, "i"));
          return m ? Number(m[1]) : null;
        })
        .filter((n) => n !== null)
    );
    let nextNum = zoneTables.length + 1;
    while (usedNums.has(nextNum)) nextNum += 1;

    const col = zoneTables.length % 4;
    const row = Math.floor(zoneTables.length / 4);
    const newTable = {
      id: `${prefix.toLowerCase()}_${Date.now()}`,
      zoneId,
      label: `${prefix}${nextNum}`,
      shape: "square",
      style: "standard",
      seats: 4,
      xPct: Math.min(78, 8 + col * 20),
      yPct: Math.min(72, 14 + row * 24),
      wPct: 16,
      hPct: 18,
      rot: 0,
      status: "free",
    };
    setTables((prev) => [...prev, newTable]);
    setSelectedEditId(newTable.id);
    setHasUnsavedFloor(true);
    showToast(`Mesa ${newTable.label} añadida`);
  };

  // Drag en modo editar con coordenadas en porcentaje (0-100%)
  const dragRef = useRef(null);
  const canvasRef = useRef(null);
  const handleTablePointerDown = (e, table) => {
    if (floorMode !== "edit" || accessRole !== "manager") return;
    e.stopPropagation();
    setSelectedEditId(table.id);
    setDeleteConfirmTableId(null);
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
      const dxPct = ((e.clientX - startX) / widthPx) * 100;
      const dyPct = ((e.clientY - startY) / heightPx) * 100;
      const rawX = origXPct + dxPct;
      const rawY = origYPct + dyPct;
      const nx = snapToGrid ? Math.round(rawX / 2) * 2 : rawX;
      const ny = snapToGrid ? Math.round(rawY / 2) * 2 : rawY;
      setTables((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          return {
            ...t,
            xPct: clampPct(nx, 1, Math.max(1, 99 - t.wPct)),
            yPct: clampPct(ny, 1, Math.max(1, 99 - t.hPct)),
          };
        })
      );
      setHasUnsavedFloor(true);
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
    setTables(INITIAL_TABLES);
    setSavedTablesSnapshot(INITIAL_TABLES);
    setHasUnsavedFloor(false);
    setSelectedEditId(null);
    setDeleteConfirmTableId(null);
    setTickets(createInitialTickets());
    setPayments(createInitialPayments());
    setTableGroups([]);
    setPendingOps([]);
    setActiveTableId(null);
    setCheckoutOpen(false);
    showToast("Demo restaurada (Bar La Esquina)");
  };

  const toggleItemReady = (tableId, lineId) => {
    if (accessRole === "waiter" && hasKitchenDisplay) return;
    setTickets((prev) => {
      const cur = prev[tableId];
      if (!cur) return prev;
      return {
        ...prev,
        [tableId]: {
          ...cur,
          lines: cur.lines.map((l) =>
            l.id === lineId ? { ...l, readyAt: l.readyAt ? null : new Date().toISOString() } : l
          ),
        },
      };
    });
  };

  const exportCsv = () => {
    const header = "id,mesa,metodo,subtotal_eur,propina_eur,total_eur,fecha\n";
    const rows = payments
      .map((p) => `${p.id},${p.tableLabel},${p.method},${(p.subtotalCents / 100).toFixed(2)},${(p.tipCents / 100).toFixed(2)},${(p.totalCents / 100).toFixed(2)},${p.paidAt}`)
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "turnofacil_caja.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  // Pantalla /acceso
  if (!accessRole) {
    return (
      <div className={darkMode ? "dark" : ""}>
        <div className="relative flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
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
              <div className="mt-3 w-full max-w-xs">
                <label htmlFor="demo-bar-name" className="sr-only">
                  Nombre de tu bar para la demo
                </label>
                <input
                  id="demo-bar-name"
                  type="text"
                  value={barName}
                  onChange={(e) => setBarName(e.target.value)}
                  placeholder="Nombre de tu bar..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-center text-sm font-bold text-slate-900 shadow-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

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

            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => enterRole("manager")}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                Demo guiada (Bar La Esquina)
              </button>
              <button
                type="button"
                onClick={() => enterRole("waiter")}
                className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-4 py-1.5 text-xs font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                <QrCode className="h-3.5 w-3.5" />
                /vincular?token=TF-DEMO-2026
              </button>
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
          { id: "cash", label: "Caja", icon: Wallet },
          { id: "team", label: "Equipo", icon: Users },
        ]
      : accessRole === "waiter"
        ? [
            { id: "floor", label: "Plano", icon: LayoutGrid },
            { id: "kds", label: "Comandas", icon: ClipboardList },
          ]
        : [{ id: "kds", label: "Comandas", icon: ClipboardList }];

  const visibleTables = tables.filter((t) => t.zoneId === zoneId);

  return (
    <div className={darkMode ? "dark" : ""}>
      <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        {/* Cabecera */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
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
            <nav className="flex items-center gap-1">
              {allowedTabs.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setView(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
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
            {pendingOps.length > 0 && (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                {pendingOps.length} pend.
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                isPaused
                  ? "border-sky-400 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200"
                  : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
              }`}
            >
              {isPaused ? <Play className="h-3.5 w-3.5" /> : <Coffee className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isPaused ? "Reanudar" : "Pausar"}</span>
            </button>
            <button
              type="button"
              onClick={() => setPinLocked(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Bloquear PIN</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAccessRole(null);
                showToast(`Salida fichada · ${activeStaff.fullName}`);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Salida</span>
            </button>
            <button
              type="button"
              onClick={handleResetDemo}
              className="rounded-xl border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              title="Resetear demo"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="rounded-xl border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              title="Cambiar tema"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Contenido */}
        <main className="mx-auto max-w-6xl p-4">
          {/* VISTA PLANO */}
          {view === "floor" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {INITIAL_ZONES.map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => setZoneId(z.id)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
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
                  {groupSelectIds.length >= 2 && (
                    <button
                      type="button"
                      onClick={handleCreateGroup}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <Link2 className="h-3.5 w-3.5" /> Unir ({groupSelectIds.length})
                    </button>
                  )}
                  {accessRole === "manager" && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowSeats((s) => !s)}
                        className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold ${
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
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <Plus className="h-3.5 w-3.5" /> Añadir mesa
                          </button>
                          <button
                            type="button"
                            disabled={tableHistory.length === 0}
                            onClick={handleUndo}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
                          >
                            <Undo2 className="h-3.5 w-3.5" /> Deshacer
                          </button>
                          <button
                            type="button"
                            onClick={() => setSnapToGrid((s) => !s)}
                            className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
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
                            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-white ${
                              hasUnsavedFloor ? "bg-indigo-600 hover:bg-indigo-700" : "bg-slate-700"
                            }`}
                          >
                            <Save className="h-3.5 w-3.5" /> Guardar
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setFloorMode((m) => {
                            const next = m === "service" ? "edit" : "service";
                            if (next === "service") {
                              setSelectedEditId(null);
                              setDeleteConfirmTableId(null);
                            }
                            return next;
                          });
                        }}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                          floorMode === "edit"
                            ? "bg-amber-500 text-slate-950"
                            : "border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900"
                        }`}
                      >
                        {floorMode === "edit" ? "Editando plano" : "Editar plano"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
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
                  {visibleTables.map((table) => {
                    const meta = STATUS_META[table.status] || STATUS_META.free;
                    const lines = tickets[table.id]?.lines || [];
                    const subtotal = lines.reduce((a, l) => a + l.priceCents * l.qty, 0);
                    const grp = tableGroups.find((g) => g.memberIds.includes(table.id));
                    const isGrpSelected = groupSelectIds.includes(table.id);
                    const isSelectedEdit = floorMode === "edit" && selectedEditId === table.id;
                    const isStructural = isStructuralShape(table.shape);
                    const customStyle = getStyleClasses(table.style);
                    const shapeCls =
                      table.shape === "round"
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
                          if (!isStructural) setActiveTableId(table.id);
                        }}
                        style={{
                          left: `${table.xPct}%`,
                          top: `${table.yPct}%`,
                          width: `${table.wPct}%`,
                          height: `${table.hPct}%`,
                          transform: `rotate(${table.rot}deg)`,
                        }}
                        className={`absolute flex select-none flex-col items-center justify-center border-2 shadow-sm transition ${shapeCls} ${
                          customStyle || meta.bg
                        } ${isGrpSelected ? "ring-2 ring-indigo-500" : ""} ${
                          isSelectedEdit ? "ring-2 ring-amber-400 ring-offset-2 dark:ring-offset-slate-900" : ""
                        } ${floorMode === "edit" ? "cursor-grab active:cursor-grabbing" : isStructural ? "cursor-default" : "cursor-pointer"}`}
                      >
                        <SeatRing seats={table.seats} shape={table.shape} visible={showSeats} />
                        <div style={{ transform: `rotate(${-table.rot}deg)` }} className="relative z-10 text-center">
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
                        </div>
                        {floorMode === "service" && !isStructural && (
                          <input
                            type="checkbox"
                            checked={isGrpSelected}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setGroupSelectIds((prev) =>
                                e.target.checked ? [...prev, table.id] : prev.filter((x) => x !== table.id)
                              )
                            }
                            title="Seleccionar para unir mesas"
                            className="absolute right-1.5 top-1.5 z-20 h-3.5 w-3.5 accent-indigo-600"
                          />
                        )}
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
                                className={`rounded-lg border px-2 py-1.5 font-bold ${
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

                        <div>
                          <label className="mb-1 block font-bold">Estilo visual</label>
                          <div className="grid grid-cols-3 gap-1.5">
                            {STYLE_OPTIONS.map((st) => (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => updateTableElement(selectedEditElement.id, { style: st.id })}
                                className={`rounded-lg border px-2 py-1.5 font-bold ${
                                  (selectedEditElement.style || "standard") === st.id
                                    ? "border-indigo-600 bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                                    : "border-slate-200 dark:border-slate-700"
                                }`}
                              >
                                {st.label}
                              </button>
                            ))}
                          </div>
                        </div>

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
                                className="rounded-lg border border-slate-200 py-1 font-bold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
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
                              className="rounded-lg border border-slate-300 px-2 py-1 font-bold dark:border-slate-700 dark:bg-slate-800"
                            />
                            <input
                              type="number"
                              min="4"
                              max="55"
                              value={Math.round(selectedEditElement.hPct)}
                              onChange={(e) => updateTableElement(selectedEditElement.id, { hPct: e.target.value })}
                              className="rounded-lg border border-slate-300 px-2 py-1 font-bold dark:border-slate-700 dark:bg-slate-800"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between font-bold">
                            <span>Rotación ({selectedEditElement.rot}°)</span>
                            <RotateCw className="h-3.5 w-3.5 text-slate-400" />
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="345"
                            step="15"
                            value={selectedEditElement.rot}
                            onChange={(e) => updateTableElement(selectedEditElement.id, { rot: Number(e.target.value) })}
                            className="w-full accent-indigo-600"
                          />
                          <div className="mt-1.5 grid grid-cols-4 gap-1">
                            {[-15, 15, 0, 90].map((val) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() =>
                                  updateTableElement(selectedEditElement.id, (cur) => ({
                                    rot: val === 0 || val === 90 ? val : cur.rot + val,
                                  }))
                                }
                                className="rounded-lg border border-slate-200 py-1 font-bold dark:border-slate-700"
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
                          {deleteConfirmTableId === selectedEditElement.id ? (
                            <div className="space-y-1.5 rounded-xl border border-rose-300 bg-rose-50 p-2.5 dark:border-rose-800 dark:bg-rose-950/50">
                              <p className="text-[11px] font-bold text-rose-800 dark:text-rose-200">
                                Tiene comanda abierta. ¿Eliminar de todas formas?
                              </p>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteElement(selectedEditElement.id)}
                                  className="flex-1 rounded-lg bg-rose-600 py-1.5 font-bold text-white"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmTableId(null)}
                                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold dark:border-slate-700"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleDeleteElement(selectedEditElement.id)}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2 font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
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
                        <div className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold dark:border-slate-700">
                          <button type="button" onClick={() => updateTableElement(selectedEditElement.id, (c) => ({ seats: c.seats - 1 }))}>-</button>
                          <span className="px-1">{selectedEditElement.seats} pax</span>
                          <button type="button" onClick={() => updateTableElement(selectedEditElement.id, (c) => ({ seats: c.seats + 1 }))}>+</button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => updateTableElement(selectedEditElement.id, (c) => ({ rot: c.rot + 15 }))}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold dark:border-slate-700"
                      >
                        +15°
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteElement(selectedEditElement.id)}
                        className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white"
                      >
                        Borrar
                      </button>
                    </div>
                  </div>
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
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                        kdsStation === st ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"
                      }`}
                    >
                      {st === "all" ? "Todo" : st === "bar" ? "Barra" : "Cocina"}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setKdsOnlyDelayed((v) => !v)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                      kdsOnlyDelayed ? "bg-amber-500 text-slate-950" : "bg-slate-100 dark:bg-slate-800"
                    }`}
                  >
                    Solo demora
                  </button>
                  <button
                    type="button"
                    onClick={() => setKdsHideReady((v) => !v)}
                    className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold dark:bg-slate-800"
                  >
                    {kdsHideReady ? "Ver listas" : "Ocultar listas"}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setKdsLayout((m) => (m === "compact" ? "grid" : "compact"))}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold dark:border-slate-700"
                  >
                    {kdsLayout === "compact" ? "Vista: Rejilla" : "Compacto móvil"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setKdsSound((s) => !s)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold dark:border-slate-700"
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
                {tables
                  .filter((t) => (tickets[t.id]?.lines || []).some((l) => l.status === "sent"))
                  .map((t) => {
                    const sentAt = tickets[t.id]?.lastSentAt;
                    const items = (tickets[t.id]?.lines || []).filter(
                      (l) =>
                        l.status === "sent" &&
                        (kdsStation === "all" || l.station === kdsStation) &&
                        (!kdsHideReady || !l.readyAt)
                    );
                    if (items.length === 0) return null;
                    const isExpanded = Boolean(expandedKdsIds[t.id]);
                    return (
                      <div key={t.id} className="rounded-2xl border-2 border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedKdsIds((prev) => ({ ...prev, [t.id]: !prev[t.id] }))}
                            className="text-left"
                          >
                            <span className="text-lg font-black">Mesa {t.label}</span>
                            {isExpanded && sentAt && (
                              <span className="ml-2 text-[11px] font-semibold text-slate-500">
                                {new Date(sentAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            )}
                          </button>
                          <ElapsedBadge sentAt={sentAt} warnMinutes={kdsWarnMin} />
                        </div>
                        <div className="space-y-2">
                          {items.map((l) => (
                            <button
                              key={l.id}
                              type="button"
                              onClick={() => toggleItemReady(t.id, l.id)}
                              className={`flex min-h-[48px] w-full items-center justify-between rounded-xl border-2 px-3 py-2 text-left text-sm transition ${
                                l.readyAt
                                  ? "border-emerald-400 bg-emerald-50 line-through opacity-75 dark:border-emerald-800 dark:bg-emerald-950/40"
                                  : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/40"
                              }`}
                            >
                              <span className="font-extrabold">
                                {l.qty}× {l.name}
                              </span>
                              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-black uppercase dark:bg-slate-800">
                                {l.readyAt ? "Reabrir" : "Lista"}
                              </span>
                            </button>
                          ))}
                        </div>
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
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                >
                  <Download className="h-4 w-4" /> Descargar CSV
                </button>
                <button
                  type="button"
                  onClick={() => setCloseShiftConfirm(true)}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
                >
                  Cerrar turno y repartir propinas
                </button>
              </div>
            </div>
          )}

          {/* VISTA EQUIPO */}
          {view === "team" && accessRole === "manager" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <h3 className="text-sm font-extrabold">Modo sin pantalla en cocina (BYOD)</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Funciona en los móviles que ya tenéis; si desactivas la pantalla de cocina, el camarero puede marcar ítems como servidos y cobrar sin bloqueos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setHasKitchenDisplay((v) => !v);
                    showToast(!hasKitchenDisplay ? "Pantalla de cocina activada" : "Modo híbrido sin pantalla en cocina");
                  }}
                  className={`rounded-xl px-3.5 py-2 text-xs font-extrabold ${
                    hasKitchenDisplay
                      ? "bg-emerald-600 text-white"
                      : "bg-amber-500 text-slate-950"
                  }`}
                >
                  {hasKitchenDisplay ? "Pantalla cocina: ON" : "Sin pantalla cocina"}
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-col items-center gap-4 sm:flex-row">
                  <SimpleQrSvg value="https://turnofacil.es/vincular?token=TF-DEMO-2026" />
                  <div className="space-y-2 text-center sm:text-left">
                    <h3 className="text-base font-extrabold">QR de vinculación · Camarero / Cocina</h3>
                    <p className="text-xs text-slate-500">Token activo: <code className="font-mono font-bold">TF-DEMO-2026</code></p>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText("https://turnofacil.es/vincular?token=TF-DEMO-2026");
                        showToast("Enlace copiado");
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold dark:border-slate-700"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copiar enlace
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {devices.map((d) => (
                  <div key={d.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center gap-2">
                      <Smartphone className="h-4 w-4 text-slate-500" />
                      <div>
                        <div className="font-bold">{d.label}</div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-500">
                          <Wifi className="h-3 w-3 text-emerald-500" /> {d.lastSeen}
                        </div>
                      </div>
                    </div>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${d.battery <= 20 ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>
                      {d.charging ? <BatteryCharging className="h-3.5 w-3.5" /> : d.battery <= 20 ? <BatteryLow className="h-3.5 w-3.5" /> : d.battery <= 60 ? <BatteryMedium className="h-3.5 w-3.5" /> : <BatteryFull className="h-3.5 w-3.5" />}
                      {d.battery}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>

        {/* DRAWER MESA */}
        {activeTable && !checkoutOpen && (
          <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50" onClick={() => setActiveTableId(null)}>
            <div className="flex h-full w-full max-w-md flex-col bg-white p-4 shadow-2xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <h2 className="text-lg font-extrabold">Mesa {activeTable.label}</h2>
                  <p className="text-xs text-slate-500">{STATUS_META[activeTable.status]?.label}</p>
                </div>
                <button type="button" onClick={() => setActiveTableId(null)} className="rounded-xl p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-3 flex gap-1.5">
                {["free", "occupied", "bill_requested", "cleaning"].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTableStatus(activeTable.id, st)}
                    className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold ${
                      activeTable.status === st ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"
                    }`}
                  >
                    {STATUS_META[st].label}
                  </button>
                ))}
              </div>

              <div className="mt-3 flex gap-1">
                {["drinks", "food"].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    className={`rounded-lg px-3 py-1 text-xs font-bold ${
                      category === c ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800"
                    }`}
                  >
                    {c === "drinks" ? "Bebidas" : "Comida"}
                  </button>
                ))}
              </div>

              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {MENU_ITEMS.filter((m) => m.cat === category).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addMenuItemToTable(activeTable.id, item)}
                    className="rounded-xl border border-slate-200 p-2 text-left text-xs hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <div className="font-bold">{item.name}</div>
                    <div className="text-[11px] text-slate-500">{fmtEur(item.priceCents)}</div>
                  </button>
                ))}
              </div>

              <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between text-sm font-extrabold">
                  <span>Subtotal</span>
                  <span>{fmtEur(activeSubtotal)}</span>
                </div>
                <div className="flex gap-2">
                  {draftCount > 0 && (
                    <button
                      type="button"
                      onClick={() => sendDraftToKds(activeTable.id)}
                      className="flex-1 rounded-xl bg-amber-500 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
                    >
                      Enviar ({draftCount})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={activeSubtotal <= 0}
                    onClick={() => {
                      setPayMethod("card");
                      setTipEurInput("0.00");
                      setCardEurInput((activeSubtotal / 100).toFixed(2));
                      setCashReceivedEur("0.00");
                      setCheckoutOpen(true);
                    }}
                    className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40"
                  >
                    Cobrar {fmtEur(activeSubtotal)}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODAL COBRO */}
        {checkoutOpen && activeTable && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setCheckoutOpen(false)}>
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <h3 className="text-base font-extrabold">Cobrar Mesa {activeTable.label}</h3>
                <button type="button" onClick={() => setCheckoutOpen(false)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayMethod("card")}
                    className={`flex items-center justify-center gap-1 rounded-xl border py-2.5 text-xs font-bold ${payMethod === "card" ? "border-slate-900 bg-slate-900 text-white dark:border-indigo-500 dark:bg-indigo-600" : "border-slate-200 dark:border-slate-700"}`}
                  >
                    <CreditCard className="h-3.5 w-3.5" /> Tarjeta
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod("cash")}
                    className={`flex items-center justify-center gap-1 rounded-xl border py-2.5 text-xs font-bold ${payMethod === "cash" ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-200 dark:border-slate-700"}`}
                  >
                    <Banknote className="h-3.5 w-3.5" /> Efectivo
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod("mixed")}
                    className={`flex items-center justify-center gap-1 rounded-xl border py-2.5 text-xs font-bold ${payMethod === "mixed" ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 dark:border-slate-700"}`}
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
                  className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Cobrar y pasar a limpieza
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
                  className={`flex-1 rounded-xl py-1.5 text-xs font-bold ${tipSplitMode === "hours" ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"}`}
                >
                  Por horas
                </button>
                <button
                  type="button"
                  onClick={() => setTipSplitMode("equal")}
                  className={`flex-1 rounded-xl py-1.5 text-xs font-bold ${tipSplitMode === "equal" ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950" : "bg-slate-100 dark:bg-slate-800"}`}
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
                onClick={() => {
                  setClosedShifts((prev) => [{ id: Date.now(), tipsCents: cashSummary.tipsCents }, ...prev]);
                  setCloseShiftConfirm(false);
                  showToast("Turno cerrado y reparto guardado");
                }}
                className="mt-4 w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white"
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
              <h3 className="text-base font-extrabold">Cambiar de camarero</h3>
              <p className="text-xs text-slate-500">Demo: 1234 · 2345 · 3456 · 4567</p>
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
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white dark:bg-emerald-500 dark:text-slate-950"
              >
                Entrar
              </button>
            </div>
          </div>
        )}

        {toast && (
          <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-lg dark:bg-emerald-500 dark:text-slate-950">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}