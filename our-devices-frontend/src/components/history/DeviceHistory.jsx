import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useVisiblePolling from "../../hooks/useVisiblePolling";
import { getDeviceHistory } from "../../service/deviceService";
import { formatDateTimeShort, formatDuration } from "../../utils/history";
import { ActivityTimeline, MetricChart } from "./HistoryCharts";

const RANGES = [
  { hours: 24, label: "24 h" },
  { hours: 24 * 7, label: "7 días" },
  { hours: 24 * 30, label: "30 días" },
];

const REFRESH_MS = 5 * 60 * 1000;

const percent = (value, axis) => (axis ? `${Math.round(value)}` : `${Math.round(value)}%`);
const gigabytes = (value, axis) =>
  axis ? `${Math.round(value)}` : `${value.toFixed(1)} GB`;

function Stat({ label, value, hint }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1 truncate text-lg font-semibold text-white">{value}</p>
      {hint ? <p className="truncate text-[11px] text-slate-400">{hint}</p> : null}
    </div>
  );
}

function describeSample(sample) {
  const parts = [];
  if (sample.background) parts.push("Reporte en segundo plano");
  if (sample.batteryCharging === true) parts.push("Cargando");
  return parts.join(" · ");
}

/** Historial del dispositivo: actividad, métricas en el tiempo y vista en tabla. */
export default function DeviceHistory({ deviceId }) {
  const [hours, setHours] = useState(24);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!deviceId) return;
    setLoading(true);
    try {
      const data = await getDeviceHistory(deviceId, hours);
      setHistory({ ...data, deviceId, hours });
      setError("");
    } catch {
      setError("No se pudo cargar el historial de este dispositivo.");
    } finally {
      setLoading(false);
    }
  }, [deviceId, hours]);

  // La primera carga y el refresco periódico los hace useVisiblePolling; aquí solo los cambios
  // de dispositivo o de rango.
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) void load();
    mounted.current = true;
  }, [load]);
  useVisiblePolling(load, REFRESH_MS);

  const view = useMemo(() => {
    if (!history || history.deviceId !== deviceId || history.hours !== hours) return null;
    const from = Date.parse(history.from);
    const to = Date.parse(history.to);
    const samples = history.samples.map((sample) => ({ ...sample, time: Date.parse(sample.capturedAt) }));
    const sessions = history.sessions.map((session) => ({
      ...session,
      start: Date.parse(session.start),
      end: session.end ? Date.parse(session.end) : null,
    }));
    const activeMs = sessions.reduce(
      (total, session) => total + Math.max(0, Math.min(to, session.end ?? to) - Math.max(from, session.start)),
      0,
    );
    const cpuValues = samples.map((sample) => sample.cpuUsagePercent).filter((value) => value != null);
    const batteryValues = samples.map((sample) => sample.batteryLevel).filter((value) => value != null);
    const storageValues = samples.map((sample) => sample.freeStorageMB).filter((value) => value != null);
    const series = (pick) => samples.map((sample) => ({ time: sample.time, value: pick(sample), sample }));
    return {
      from,
      to,
      samples,
      sessions,
      activeMs,
      cpuAverage: cpuValues.length ? cpuValues.reduce((a, b) => a + b, 0) / cpuValues.length : null,
      batteryMin: batteryValues.length ? Math.min(...batteryValues) : null,
      cpu: series((sample) => sample.cpuUsagePercent),
      memory: series((sample) => sample.memoryUsagePercent),
      battery: series((sample) => sample.batteryLevel),
      storage: series((sample) => (sample.freeStorageMB == null ? null : sample.freeStorageMB / 1024)),
      storageMax: storageValues.length ? Math.max(...storageValues) / 1024 : 0,
      hasCpu: cpuValues.length > 0,
      hasMemory: samples.some((sample) => sample.memoryUsagePercent != null),
      hasBattery: batteryValues.length > 0,
      hasStorage: storageValues.length > 0,
    };
  }, [history, deviceId, hours]);

  return (
    <section className="mt-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Historial</h2>
          <p className="text-xs text-slate-400">
            Una muestra cada 5 minutos mientras el equipo reporta. Se conservan 30 días.
          </p>
        </div>
        <div role="group" aria-label="Rango del historial" className="flex rounded-lg border border-slate-700 p-0.5">
          {RANGES.map((range) => (
            <button
              key={range.hours}
              type="button"
              aria-pressed={hours === range.hours}
              onClick={() => setHours(range.hours)}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                hours === range.hours ? "bg-blue-500/20 text-blue-200" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {range.label}
            </button>
          ))}
        </div>
      </div>

      {error ? <p role="alert" className="mt-3 text-sm text-amber-200">{error}</p> : null}

      {!view ? (
        <p className="py-8 text-center text-sm text-slate-400">
          {loading ? "Cargando historial..." : error ? "" : "Sin historial."}
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat
              label="Tiempo activo"
              value={formatDuration(view.activeMs)}
              hint={`${Math.round((100 * view.activeMs) / (view.to - view.from))}% del período`}
            />
            <Stat label="Conexiones" value={view.sessions.length} hint="Períodos activos en el rango" />
            <Stat
              label="CPU promedio"
              value={view.cpuAverage == null ? "—" : `${Math.round(view.cpuAverage)}%`}
            />
            <Stat
              label="Batería mínima"
              value={view.batteryMin == null ? "—" : `${view.batteryMin}%`}
            />
          </div>

          <div className="mt-4">
            <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-blue-300">
              Actividad
            </h3>
            {view.sessions.length ? (
              <ActivityTimeline sessions={view.sessions} from={view.from} to={view.to} />
            ) : (
              <p className="text-xs text-slate-400">No estuvo activo en este período.</p>
            )}
          </div>

          {view.samples.length ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {view.hasCpu ? (
                <MetricChart title="CPU" points={view.cpu} from={view.from} to={view.to} yMax={100} formatValue={percent} describeSample={describeSample} />
              ) : null}
              {view.hasMemory ? (
                <MetricChart title="Memoria en uso" points={view.memory} from={view.from} to={view.to} yMax={100} formatValue={percent} describeSample={describeSample} />
              ) : null}
              {view.hasBattery ? (
                <MetricChart title="Batería" points={view.battery} from={view.from} to={view.to} yMax={100} formatValue={percent} describeSample={describeSample} />
              ) : null}
              {view.hasStorage ? (
                <MetricChart
                  title="Almacenamiento libre (GB)"
                  points={view.storage}
                  from={view.from}
                  to={view.to}
                  yMax={Math.max(1, Math.ceil(view.storageMax * 1.1))}
                  formatValue={gigabytes}
                  describeSample={describeSample}
                />
              ) : null}
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-400">
              Aún no hay muestras en este período. Aparecen a los pocos minutos de que el equipo reporte.
            </p>
          )}

          {view.samples.length ? (
            <details className="mt-3 text-xs text-slate-300">
              <summary className="cursor-pointer select-none text-slate-400 hover:text-slate-200">
                Ver como tabla ({view.samples.length} muestras)
              </summary>
              <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-800">
                <table className="w-full text-left">
                  <thead className="sticky top-0 bg-slate-900 text-[11px] uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">Fecha</th>
                      <th className="px-3 py-2 font-medium">CPU</th>
                      <th className="px-3 py-2 font-medium">Memoria</th>
                      <th className="px-3 py-2 font-medium">Batería</th>
                      <th className="px-3 py-2 font-medium">Almac. libre</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...view.samples].reverse().map((sample) => (
                      <tr key={sample.time} className="border-t border-slate-800/80">
                        <td className="px-3 py-1.5">{formatDateTimeShort(sample.time)}</td>
                        <td className="px-3 py-1.5">{sample.cpuUsagePercent == null ? "—" : `${Math.round(sample.cpuUsagePercent)}%`}</td>
                        <td className="px-3 py-1.5">{sample.memoryUsagePercent == null ? "—" : `${Math.round(sample.memoryUsagePercent)}%`}</td>
                        <td className="px-3 py-1.5">
                          {sample.batteryLevel == null ? "—" : `${sample.batteryLevel}%${sample.batteryCharging ? " · cargando" : ""}`}
                        </td>
                        <td className="px-3 py-1.5">{sample.freeStorageMB == null ? "—" : `${(sample.freeStorageMB / 1024).toFixed(1)} GB`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}
        </>
      )}
    </section>
  );
}
