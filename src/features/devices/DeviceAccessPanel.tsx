import { useMemo, useState } from "react";
import {
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  ChefHat,
  Copy,
  Link2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UtensilsCrossed,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { QrCode } from "../../components/QrCode";
import type { BoundDevice, CreatedDeviceLink, DeviceLink, DeviceRole, ManagerBindRequest, TemporaryLinkRole } from "../../domain";
import { repoErrorMessage, useRepoQuery, useRepository } from "../../repositories/react";

const ROLE_INFO: Record<DeviceRole, { title: string; short: string; hint: string; Icon: typeof ChefHat }> = {
  waiter: { title: "QR Sala", short: "Sala", hint: "Para los móviles de camareros: plano, comandas, cobro y fichaje.", Icon: UtensilsCrossed },
  kitchen: { title: "QR Cocina / Barra", short: "Cocina / Barra", hint: "Para la tablet o móvil de cocina y barra: pantalla de comandas (KDS).", Icon: ChefHat },
  manager: {
    title: "QR Gerente",
    short: "Gerente",
    hint: "Para la oficina. No da acceso por sí solo: pide un código enviado a tu email o tu aprobación aquí, y después el PIN de gerente.",
    Icon: ShieldCheck,
  },
};

const PRINTED_ROLES = ["waiter", "kitchen", "manager"] as const;

const TTL_OPTIONS = [
  { minutes: 60, label: "1 hora" },
  { minutes: 24 * 60, label: "24 horas" },
  { minutes: 7 * 24 * 60, label: "7 días" },
];

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const lastSeenLabel = (iso: string | null) => {
  if (!iso) return "Sin conexión";
  const mins = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return "Ahora";
  if (mins < 60) return `Hace ${mins} min`;
  return `Hace ${Math.floor(mins / 60)} h`;
};

const btn = "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-bold";
const btnGhost = `${btn} border border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800`;
const card = "rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900";

/** Panel del gerente: QR impresos por rol (ver, reimprimir, renovar), enlaces temporales y dispositivos vinculados. */
export function DeviceAccessPanel({ onToast, onPrintSheet }: { onToast: (msg: string) => void; onPrintSheet?: () => void }) {
  const repo = useRepository();
  const { data: devices } = useRepoQuery(["devices"], (r) => r.listDevices(), [] as BoundDevice[]);
  const { data: allLinks } = useRepoQuery(["devices"], (r) => r.listDeviceLinks({ includeInactive: true }), [] as DeviceLink[]);
  const { data: printed } = useRepoQuery(
    ["devices"],
    async (r) => ({
      waiter: await r.getPrintedLink("waiter"),
      kitchen: await r.getPrintedLink("kitchen"),
      manager: await r.getPrintedLink("manager"),
    }),
    { waiter: null, kitchen: null, manager: null } as Record<DeviceRole, CreatedDeviceLink | null>,
  );
  const { data: requests } = useRepoQuery(["devices"], (r) => r.listManagerBindRequests(), [] as ManagerBindRequest[]);

  const linkById = useMemo(() => new Map(allLinks.map((l) => [l.id, l])), [allLinks]);
  const activeDevices = devices.filter((d) => !d.revokedAt);
  const revokedDevices = devices.filter((d) => d.revokedAt);

  const copy = (url: string) => {
    void navigator.clipboard?.writeText(url);
    onToast("Enlace copiado");
  };

  return (
    <div className="space-y-4">
      {requests.length > 0 && <ManagerRequests requests={requests} onToast={onToast} />}

      {onPrintSheet && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">Después de renovar un QR, vuelve a imprimir la hoja y cambia el papel.</p>
          <button type="button" onClick={onPrintSheet} className={`${btn} bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950`}>
            <Printer className="h-3.5 w-3.5" /> Imprimir hoja de QR
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PRINTED_ROLES.map((role) => (
          <PrintedQrCard
            key={role}
            role={role}
            current={printed[role]}
            devices={activeDevices.filter((d) => d.role === role)}
            linkById={linkById}
            onCopy={copy}
            onRotate={async (revokeDevices) => {
              try {
                const res = await repo.rotatePrintedLink(role, { revokeDevices });
                onToast(
                  res.revokedDeviceIds.length > 0
                    ? `${ROLE_INFO[role].title} renovado · ${res.revokedDeviceIds.length} dispositivo(s) desconectado(s)`
                    : `${ROLE_INFO[role].title} renovado · imprime el nuevo`,
                );
                return true;
              } catch (err) {
                onToast(repoErrorMessage(err));
                return false;
              }
            }}
          />
        ))}
      </div>

      <TemporaryLinks
        links={allLinks.filter((l) => l.kind === "temporary" && !l.revokedAt && (!l.expiresAt || Date.parse(l.expiresAt) > Date.now()))}
        devices={activeDevices}
        onCopy={copy}
        onToast={onToast}
      />

      <section className={card}>
        <h3 className="text-sm font-extrabold">Dispositivos conectados ({activeDevices.length})</h3>
        <p className="mb-3 text-xs text-slate-500">Si se pierde un móvil o alguien deja el equipo, desconéctalo aquí.</p>
        {activeDevices.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">No hay dispositivos conectados.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {activeDevices.map((d) => (
              <DeviceRow key={d.id} device={d} link={d.linkId ? linkById.get(d.linkId) : undefined} onToast={onToast} />
            ))}
          </ul>
        )}
        {revokedDevices.length > 0 && (
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer font-bold text-slate-500">Desconectados ({revokedDevices.length})</summary>
            <ul className="mt-2 space-y-1">
              {revokedDevices.map((d) => (
                <li key={d.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-slate-500 dark:bg-slate-800/50">
                  <span>
                    {d.label} · {ROLE_INFO[d.role].short}
                  </span>
                  <span>desde {fmtDate(d.revokedAt!)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}

function PrintedQrCard({
  role,
  current,
  devices,
  linkById,
  onCopy,
  onRotate,
}: {
  role: DeviceRole;
  current: CreatedDeviceLink | null;
  devices: BoundDevice[];
  linkById: Map<string, DeviceLink>;
  onCopy: (url: string) => void;
  onRotate: (revokeDevices: boolean) => Promise<boolean>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [revokeDevices, setRevokeDevices] = useState(false);
  const [busy, setBusy] = useState(false);
  const { title, hint, Icon } = ROLE_INFO[role];

  // Dispositivos de este rol que entraron con algún QR impreso (actual o anterior): son los que caerían.
  const viaPrinted = devices.filter((d) => d.linkId && linkById.get(d.linkId)?.kind === "printed");
  const viaCurrent = viaPrinted.filter((d) => d.linkId === current?.link.id);

  const confirm = async () => {
    setBusy(true);
    const ok = await onRotate(revokeDevices);
    setBusy(false);
    if (ok) {
      setConfirming(false);
      setRevokeDevices(false);
    }
  };

  return (
    <section className={card} aria-label={title}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-5 w-5 text-emerald-600" />
        <div>
          <h3 className="text-sm font-extrabold">{title}</h3>
          <p className="text-xs text-slate-500">{hint}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        {current ? (
          <QrCode value={current.url} size={148} title={`${title} para imprimir`} />
        ) : (
          <div className="flex h-[148px] w-[148px] items-center justify-center rounded-xl border-2 border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700">
            Aún no hay QR impreso
          </div>
        )}
        <div className="w-full space-y-2 text-xs">
          {current && (
            <dl className="space-y-1 text-slate-600 dark:text-slate-300">
              <div>
                <dt className="inline font-bold">Activo desde: </dt>
                <dd className="inline">{fmtDate(current.link.createdAt)}</dd>
              </div>
              <div>
                <dt className="inline font-bold">Conectados con este QR: </dt>
                <dd className="inline">{viaCurrent.length}</dd>
              </div>
              <div>
                <dt className="inline font-bold">No caduca. </dt>
                <dd className="inline">Si se filtra o se va alguien, renuévalo.</dd>
              </div>
            </dl>
          )}
          <div className="flex flex-wrap gap-1.5">
            {current && (
              <button type="button" onClick={() => onCopy(current.url)} className={btnGhost}>
                <Copy className="h-3.5 w-3.5" /> Copiar enlace
              </button>
            )}
            <button
              type="button"
              onClick={() => (current ? setConfirming(true) : void onRotate(false))}
              className={`${btn} bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950`}
            >
              <RefreshCw className="h-3.5 w-3.5" /> {current ? "Renovar QR" : "Crear QR"}
            </button>
          </div>
        </div>
      </div>

      {confirming && (
        <div role="dialog" aria-label={`Renovar ${title}`} className="mt-3 space-y-2.5 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-xs dark:border-amber-700 dark:bg-amber-950/40">
          <p className="font-bold text-amber-900 dark:text-amber-100">
            El QR impreso actual dejará de funcionar. Tendrás que imprimir y pegar el nuevo.
          </p>
          <label className="flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-lg bg-white/70 p-2.5 dark:bg-slate-900/50">
            <input
              type="checkbox"
              checked={revokeDevices}
              onChange={(e) => setRevokeDevices(e.target.checked)}
              className="mt-0.5 h-5 w-5 accent-rose-600"
            />
            <span>
              <span className="block font-bold">
                Desconectar también {viaPrinted.length === 1 ? "el dispositivo" : `los ${viaPrinted.length} dispositivos`} que entraron con QR impresos
                anteriores
              </span>
              <span className="text-slate-600 dark:text-slate-400">
                Úsalo si el QR se ha filtrado o se ha ido alguien. Tendrán que volver a escanear el QR nuevo.
              </span>
            </span>
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirm()}
              className={`${btn} flex-1 ${revokeDevices ? "bg-rose-600 text-white" : "bg-amber-500 text-slate-950"} disabled:opacity-50`}
            >
              {revokeDevices ? "Renovar y desconectar" : "Renovar QR"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className={btnGhost}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function TemporaryLinks({
  links,
  devices,
  onCopy,
  onToast,
}: {
  links: DeviceLink[];
  devices: BoundDevice[];
  onCopy: (url: string) => void;
  onToast: (msg: string) => void;
}) {
  const repo = useRepository();
  const [role, setRole] = useState<TemporaryLinkRole>("waiter");
  const [label, setLabel] = useState("");
  const [ttl, setTtl] = useState(24 * 60);
  const [created, setCreated] = useState<CreatedDeviceLink | null>(null);

  const create = async () => {
    try {
      const res = await repo.createTemporaryLink({ role, label, ttlMinutes: ttl });
      setCreated(res);
      setLabel("");
      onToast("Enlace temporal creado: cópialo ahora, después no se puede volver a ver");
    } catch (err) {
      onToast(repoErrorMessage(err));
    }
  };

  const revoke = async (link: DeviceLink) => {
    const n = devices.filter((d) => d.linkId === link.id).length;
    try {
      const res = await repo.revokeDeviceLink(link.id, { revokeDevices: true });
      onToast(`Enlace «${link.label}» anulado${n ? ` · ${res.revokedDeviceIds.length} dispositivo(s) desconectado(s)` : ""}`);
      if (created?.link.id === link.id) setCreated(null);
    } catch (err) {
      onToast(repoErrorMessage(err));
    }
  };

  return (
    <section className={card}>
      <div className="flex items-start gap-2">
        <Link2 className="mt-0.5 h-5 w-5 text-indigo-600" />
        <div>
          <h3 className="text-sm font-extrabold">Enlace temporal</h3>
          <p className="text-xs text-slate-500">Para enviar por WhatsApp a alguien que no está en el local. Caduca solo.</p>
        </div>
      </div>
      <form
        className="mt-3 flex flex-wrap items-end gap-2 text-xs"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label className="font-bold">
          Para
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Móvil de Lucía"
            className="mt-1 block min-h-[44px] w-44 rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
        </label>
        <label className="font-bold">
          Rol
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as TemporaryLinkRole)}
            className="mt-1 block min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="waiter">Sala</option>
            <option value="kitchen">Cocina / Barra</option>
          </select>
        </label>
        <label className="font-bold">
          Caduca en
          <select
            value={ttl}
            onChange={(e) => setTtl(Number(e.target.value))}
            className="mt-1 block min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            {TTL_OPTIONS.map((o) => (
              <option key={o.minutes} value={o.minutes}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={`${btn} bg-indigo-600 text-white`}>
          Crear enlace
        </button>
      </form>

      {created && (
        <div className="mt-3 flex flex-col items-center gap-3 rounded-xl border-2 border-indigo-300 bg-indigo-50 p-3 sm:flex-row dark:border-indigo-800 dark:bg-indigo-950/40">
          <QrCode value={created.url} size={112} title={`Enlace temporal ${created.link.label}`} />
          <div className="min-w-0 flex-1 space-y-1.5 text-xs">
            <p className="font-bold">
              {created.link.label} · {ROLE_INFO[created.link.role].short} · caduca {fmtDate(created.link.expiresAt!)}
            </p>
            <p className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-300">{created.url}</p>
            <p className="text-amber-800 dark:text-amber-200">Cópialo ahora: por seguridad no se puede volver a mostrar.</p>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => onCopy(created.url)} className={btnGhost}>
                <Copy className="h-3.5 w-3.5" /> Copiar enlace
              </button>
              <button type="button" onClick={() => setCreated(null)} className={btnGhost} aria-label="Ocultar enlace">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {links.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60">
              <span>
                <span className="font-bold">{l.label}</span> · {ROLE_INFO[l.role].short} · caduca {fmtDate(l.expiresAt!)}
                {l.usedAt && <span className="text-emerald-700 dark:text-emerald-300"> · usado</span>}
              </span>
              <button
                type="button"
                onClick={() => void revoke(l)}
                className={`${btn} border border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300`}
              >
                Anular
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DeviceRow({ device: d, link, onToast }: { device: BoundDevice; link?: DeviceLink; onToast: (msg: string) => void }) {
  const repo = useRepository();
  const [confirming, setConfirming] = useState(false);
  const battery = d.batteryPct;
  const origin = !link
    ? "Origen desconocido"
    : link.kind === "printed"
      ? `${link.label}${link.revokedAt ? " (anterior)" : " (actual)"}`
      : `Enlace temporal «${link.label}»`;
  const online = d.lastSeenAt !== null && Date.now() - Date.parse(d.lastSeenAt) < 5 * 60_000;

  return (
    <li className="rounded-2xl border border-slate-200 p-3 text-xs dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 basis-48 items-center gap-2">
          <Smartphone className="h-4 w-4 shrink-0 text-slate-500" />
          <div className="min-w-0">
            <div className="break-words font-bold">
              {d.label} <span className="font-medium text-slate-500">· {ROLE_INFO[d.role].short}</span>
            </div>
            <div className="flex items-center gap-1 text-[11px] text-slate-500">
              {online ? <Wifi className="h-3 w-3 text-emerald-500" /> : <WifiOff className="h-3 w-3" />}
              {lastSeenLabel(d.lastSeenAt)} · {origin}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {battery !== null && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${battery <= 20 ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}
            >
              {d.charging ? (
                <BatteryCharging className="h-3.5 w-3.5" />
              ) : battery <= 20 ? (
                <BatteryLow className="h-3.5 w-3.5" />
              ) : battery <= 60 ? (
                <BatteryMedium className="h-3.5 w-3.5" />
              ) : (
                <BatteryFull className="h-3.5 w-3.5" />
              )}
              {battery}%
            </span>
          )}
          {!confirming && (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              aria-label={`Desconectar ${d.label}`}
              className={`${btn} border border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300`}
            >
              Desconectar
            </button>
          )}
        </div>
      </div>
      {confirming && (
        <div className="mt-2 flex items-center justify-end gap-1.5">
          <span className="font-bold text-rose-700 dark:text-rose-300">¿Desconectar {d.label}?</span>
          <button
            type="button"
            onClick={async () => {
              try {
                await repo.revokeDevice(d.id);
                onToast(`${d.label} desconectado`);
              } catch (err) {
                onToast(repoErrorMessage(err));
              }
              setConfirming(false);
            }}
            className={`${btn} bg-rose-600 text-white`}
          >
            Sí, desconectar
          </button>
          <button type="button" onClick={() => setConfirming(false)} className={btnGhost}>
            No
          </button>
        </div>
      )}
    </li>
  );
}

/** Solicitudes del QR de gerente: un gerente conectado decide si ese dispositivo entra. */
function ManagerRequests({ requests, onToast }: { requests: ManagerBindRequest[]; onToast: (msg: string) => void }) {
  const repo = useRepository();
  const decide = async (req: ManagerBindRequest, approve: boolean) => {
    try {
      await repo.decideManagerBindRequest(req.id, approve);
      onToast(approve ? `Acceso de gerente aprobado · ${req.label}` : `Solicitud rechazada · ${req.label}`);
    } catch (err) {
      onToast(repoErrorMessage(err));
    }
  };
  return (
    <section
      aria-label="Solicitudes de acceso de gerente"
      className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/40"
    >
      <div className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 h-5 w-5 text-amber-700 dark:text-amber-300" />
        <div>
          <h3 className="text-sm font-extrabold text-amber-950 dark:text-amber-100">Piden acceso de gerente ({requests.length})</h3>
          <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
            Alguien ha escaneado el QR de gerente. Aprueba solo si sabes quién es; si no, recházalo y renueva el QR de gerente.
          </p>
        </div>
      </div>
      <ul className="mt-3 space-y-2">
        {requests.map((req) => (
          <li key={req.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 text-xs dark:bg-slate-900">
            <div>
              <div className="font-extrabold">{req.label}</div>
              <div className="text-slate-500">
                Pedido a las {fmtDate(req.createdAt).split(", ")[1] ?? fmtDate(req.createdAt)} · caduca a las{" "}
                {fmtDate(req.expiresAt).split(", ")[1] ?? fmtDate(req.expiresAt)}
              </div>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => void decide(req, true)}
                aria-label={`Aprobar ${req.label}`}
                className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}
              >
                Aprobar
              </button>
              <button
                type="button"
                onClick={() => void decide(req, false)}
                aria-label={`Rechazar ${req.label}`}
                className={`${btn} border border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300`}
              >
                Rechazar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
