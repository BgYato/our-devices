import { Link } from "react-router-dom";
import {
  formatDateTime,
  formatNetwork,
  formatRelative,
  formatPercent,
  getBatteryLevel,
  getDeviceName,
  getDeviceType,
  getPresenceStyle,
} from "../utils/device";
import { ConnectButton } from "./RemoteAccess";

function DeviceCard({ device, onShowLocation, onEdit, onDelete }) {
  const telemetry = device.telemetry;
  const presence = getPresenceStyle(device);
  const battery = getBatteryLevel(device);
  const displayName = getDeviceName(device);
  const deviceTypeName = getDeviceType(device);
  const lastSeen = formatRelative(device.lastSeen, "sin conexión registrada");
  const lastSeenExact = formatDateTime(device.lastSeen, "Sin conexión registrada");
  const metrics = [
    telemetry?.cpuUsagePercent != null
      ? { label: "CPU", value: formatPercent(telemetry.cpuUsagePercent) }
      : null,
    telemetry?.memoryUsagePercent != null
      ? { label: "Memoria", value: formatPercent(telemetry.memoryUsagePercent) }
      : null,
    battery != null ? { label: "Batería", value: formatPercent(battery) } : null,
    telemetry?.networkType || telemetry?.wifiSsid
      ? {
          label: "Red",
          value: formatNetwork(telemetry, "Wi-Fi"),
        }
      : null,
  ].filter(Boolean).slice(0, 2);

  return (
    <article className="flex h-[276px] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg shadow-slate-950/20 transition duration-200 hover:-translate-y-0.5 hover:border-blue-500/40 hover:shadow-blue-950/30">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            {deviceTypeName}
          </p>
          <h2 className="mt-1.5 truncate text-lg font-semibold text-white" title={displayName}>
            {displayName}
          </h2>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${presence.pill}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${presence.dot}`} />
          {presence.label}
        </span>
      </div>

      <p className="mt-2 truncate text-xs text-slate-400" title={[device.hostname, device.osName, device.osVersion].filter(Boolean).join(" · ")}>
        {[device.hostname, device.osName, device.osVersion].filter(Boolean).join(" · ") ||
          "Sin información del sistema"}
      </p>

      {metrics.length ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-2"
            >
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                {metric.label}
              </p>
              <p className="mt-1 truncate text-sm font-semibold text-slate-200" title={metric.value}>
                {metric.value}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 flex min-h-16 items-center rounded-xl border border-dashed border-slate-800 px-3 text-xs text-slate-400">
          Sin métricas recientes
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-800 pt-3">
        <p className="min-w-0 truncate text-[11px] text-slate-400" title={lastSeenExact}>
          Última señal: {lastSeen}
        </p>
        {telemetry?.locationSharingEnabled ? (
          <Link
            to={`/dashboard/devices/${device.id}/location?vista=recorrido`}
            className="shrink-0 text-[11px] font-medium text-blue-300 transition hover:text-blue-200"
          >
            Recorrido →
          </Link>
        ) : null}
      </div>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onShowLocation(device)}
          className="flex-1 rounded-lg border border-cyan-800/70 bg-cyan-950/30 px-3 py-2 text-sm font-medium text-cyan-200 transition hover:bg-cyan-950/60"
        >
          Ver detalles
        </button>
        <ConnectButton device={device} />
        <button
          type="button"
          onClick={() => onEdit(device)}
          className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-800"
          aria-label={`Editar ${displayName}`}
        >
          Editar
        </button>
        <button
          type="button"
          onClick={() => onDelete(device)}
          className="rounded-lg border border-red-900/70 px-3 py-2 text-sm font-medium text-red-300 transition hover:bg-red-950/60"
          aria-label={`Eliminar ${displayName}`}
        >
          Eliminar
        </button>
      </div>
    </article>
  );
}

export default DeviceCard;
