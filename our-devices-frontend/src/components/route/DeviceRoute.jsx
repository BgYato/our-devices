import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import useVisiblePolling from "../../hooks/useVisiblePolling";
import { deleteDeviceRoute, getDeviceRoute } from "../../service/deviceService";
import { formatDuration } from "../../utils/history";
import { dayRange, formatDistance, shiftDay, summarizeRoute, todayValue } from "../../utils/route";

const DeviceRouteMap = lazy(() => import("../map/DeviceRouteMap"));

/** El día en curso se refresca cada minuto (llegan puntos nuevos); los anteriores no cambian. */
const TODAY_REFRESH_MS = 60_000;
const RETENTION_DAYS = 30;

const shortTime = new Intl.DateTimeFormat("es-CO", { timeStyle: "short" });
const longDay = new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long" });
const formatShort = (value) => shortTime.format(new Date(value));

function dayLabel(value) {
  const today = todayValue();
  if (value === today) return "Hoy";
  if (value === shiftDay(today, -1)) return "Ayer";
  const [year, month, day] = value.split("-").map(Number);
  const text = longDay.format(new Date(year, month - 1, day));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Stat({ label, value }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-0.5 truncate text-sm font-semibold text-slate-100">{value}</p>
    </div>
  );
}

/**
 * Recorrido de un día: selector de día, resumen (distancia, horario, paradas), mapa con la ruta y
 * línea de tiempo. Al elegir una parada en la línea de tiempo, el mapa va a ella.
 */
export default function DeviceRoute({ deviceId, sharingLocation }) {
  const [day, setDay] = useState(todayValue);
  const [route, setRoute] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const requestId = useRef(0);

  const today = todayValue();
  const isToday = day === today;
  const oldest = shiftDay(today, -(RETENTION_DAYS - 1));

  const load = useCallback(
    async ({ quiet = false } = {}) => {
      const id = ++requestId.current;
      if (!quiet) setLoading(true);
      try {
        const data = await getDeviceRoute(deviceId, dayRange(day));
        if (id !== requestId.current) return;
        setRoute(data);
        setError("");
      } catch (requestError) {
        if (id !== requestId.current) return;
        setError(requestError.response?.data?.description || "No se pudo cargar el recorrido.");
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [deviceId, day],
  );

  useEffect(() => {
    setFocus(null);
    setConfirmDelete(false);
    void load();
  }, [load]);

  const refreshToday = useCallback(() => {
    if (isToday && !loading) void load({ quiet: true });
  }, [isToday, loading, load]);
  useVisiblePolling(refreshToday, TODAY_REFRESH_MS);

  const points = useMemo(() => route?.points ?? [], [route]);
  const summary = useMemo(() => summarizeRoute(points), [points]);

  const removeRoute = async () => {
    setDeleting(true);
    try {
      await deleteDeviceRoute(deviceId);
      setConfirmDelete(false);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.description || "No se pudo borrar el recorrido.");
    } finally {
      setDeleting(false);
    }
  };

  const dayButton = "rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Día */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 px-4 py-2">
        <button
          type="button"
          onClick={() => setDay((value) => shiftDay(value, -1))}
          disabled={day <= oldest}
          aria-label="Día anterior"
          className={`${dayButton} border-slate-700 text-slate-300 hover:bg-slate-800`}
        >
          ‹
        </button>
        <p className="min-w-[9rem] text-center text-sm font-semibold text-slate-100">{dayLabel(day)}</p>
        <button
          type="button"
          onClick={() => setDay((value) => shiftDay(value, 1))}
          disabled={isToday}
          aria-label="Día siguiente"
          className={`${dayButton} border-slate-700 text-slate-300 hover:bg-slate-800`}
        >
          ›
        </button>
        <input
          type="date"
          value={day}
          min={oldest}
          max={today}
          onChange={(event) => event.target.value && setDay(event.target.value)}
          aria-label="Elegir día"
          className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 [color-scheme:dark]"
        />
        {!isToday ? (
          <button
            type="button"
            onClick={() => setDay(today)}
            className={`${dayButton} border-blue-700 text-blue-200 hover:bg-blue-950/60`}
          >
            Hoy
          </button>
        ) : null}
        {loading ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-600 border-t-blue-400" aria-label="Cargando" /> : null}
      </div>

      {/* Mapa */}
      <div className="relative isolate min-h-[40vh] flex-1 lg:min-h-0">
        {points.length ? (
          <Suspense fallback={<div className="absolute inset-0 bg-slate-950" />}>
            <DeviceRouteMap
              points={points}
              segments={summary.segments}
              stops={summary.stops}
              fitKey={`${deviceId}-${day}`}
              focus={focus}
            />
          </Suspense>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-8 text-center">
            <div className="max-w-sm">
              <p className="text-base font-semibold text-slate-200">
                {loading ? "Cargando recorrido…" : error ? "No se pudo cargar el recorrido" : "Sin recorrido este día"}
              </p>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                {error ||
                  (sharingLocation
                    ? "El recorrido se arma con las ubicaciones que envía el dispositivo: al moverse y cada 15 minutos con la app en segundo plano."
                    : "Este dispositivo no está compartiendo su ubicación. Actívalo en la app para empezar a guardar su recorrido.")}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Resumen y línea de tiempo */}
      {points.length ? (
        <div className="max-h-[38vh] space-y-3 overflow-y-auto border-t border-slate-800 px-4 py-3 lg:max-h-60">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Distancia" value={formatDistance(summary.distanceMeters)} />
            <Stat
              label="Horario"
              value={`${formatShort(summary.first.capturedAt)} – ${formatShort(summary.last.capturedAt)}`}
            />
            <Stat label="Paradas" value={summary.stops.length} />
            <Stat label="Puntos" value={points.length} />
          </div>

          <ol className="space-y-1">
            <li>
              <button
                type="button"
                onClick={() => setFocus({ ...summary.first, at: Date.now() })}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-slate-300 hover:bg-slate-800"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                <span className="w-[4.5rem] shrink-0 whitespace-nowrap tabular-nums text-slate-400">{formatShort(summary.first.capturedAt)}</span>
                Primer reporte del día
              </button>
            </li>
            {summary.stops.map((stop, index) => (
              <li key={stop.start}>
                <button
                  type="button"
                  onClick={() => setFocus({ latitude: stop.latitude, longitude: stop.longitude, at: Date.now() })}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-slate-300 hover:bg-slate-800"
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap tabular-nums text-slate-400">{formatShort(stop.start)}</span>
                  Parada {index + 1} · {formatDuration(new Date(stop.end) - new Date(stop.start))}
                  <span className="text-slate-500">(hasta {formatShort(stop.end)})</span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => setFocus({ ...summary.last, at: Date.now() })}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-slate-300 hover:bg-slate-800"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-blue-500" aria-hidden="true" />
                <span className="w-[4.5rem] shrink-0 whitespace-nowrap tabular-nums text-slate-400">{formatShort(summary.last.capturedAt)}</span>
                {isToday ? "Último reporte" : "Último reporte del día"}
              </button>
            </li>
          </ol>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2 text-[11px] text-slate-500">
            <p>Se guardan los últimos {route?.retentionDays ?? RETENTION_DAYS} días. Pasa el mouse sobre un punto para ver la hora.</p>
            {confirmDelete ? (
              <span className="flex items-center gap-2">
                <span className="text-red-300">¿Borrar todo el recorrido guardado de este dispositivo?</span>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void removeRoute()}
                  className="rounded-md bg-red-700 px-2 py-1 font-semibold text-white hover:bg-red-600 disabled:opacity-50"
                >
                  {deleting ? "Borrando…" : "Sí, borrar"}
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-md px-2 py-1 text-slate-300 hover:bg-slate-800">
                  Cancelar
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="rounded-md px-2 py-1 text-red-300 transition hover:bg-red-950/50"
              >
                Borrar recorrido
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
