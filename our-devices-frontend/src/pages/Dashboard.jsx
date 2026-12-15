import { useCallback, useEffect, useRef, useState } from "react";
import { deleteDevice, getDevices } from "../service/deviceService";
import { Link } from "react-router-dom";
import DesktopAppDownload from "../components/DesktopAppDownload";
import DevicesGrid from "../components/DevicesGrid";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import { useToast } from "../hooks/useToast";
import useVisiblePolling from "../hooks/useVisiblePolling";
import { formatTime, getDeviceName, isOnline, sortDevices } from "../utils/device";

const REFRESH_INTERVAL_MS = 10_000;

function EmptyState() {
  return (
    <section className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/50 px-6 py-12 text-center">
      <h2 className="text-lg font-semibold text-white">Aún no tienes dispositivos</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-400">
        Instala el agente de escritorio o la app móvil e inicia sesión con esta misma cuenta.
        El equipo se registra solo y aparecerá aquí en unos segundos.
      </p>
    </section>
  );
}

function Dashboard() {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loadError, setLoadError] = useState("");
  const { addToast } = useToast();
  const requestInFlight = useRef(false);
  const mounted = useRef(true);
  const sortedDevices = sortDevices(devices);

  const refreshDeviceList = useCallback(async () => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setRefreshing(true);
    try {
      const latestDevices = await getDevices();
      if (!mounted.current) return;
      setDevices(latestDevices);
      setLastUpdated(new Date());
      setLoadError("");
    } catch {
      if (mounted.current) setLoadError("No se pudo actualizar el estado. Reintentando...");
    } finally {
      requestInFlight.current = false;
      if (mounted.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useVisiblePolling(refreshDeviceList, REFRESH_INTERVAL_MS);

  const handleDeviceSaved = (savedDevice) => {
    setDevices((current) =>
      current.map((device) => (device.id === savedDevice.id ? savedDevice : device))
    );
  };

  const [deviceToDelete, setDeviceToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await deleteDevice(deviceToDelete.id);
      setDevices((current) => current.filter((item) => item.id !== deviceToDelete.id));
      addToast("Dispositivo eliminado.", "success");
      setDeviceToDelete(null);
    } catch (error) {
      addToast(
        error.response?.data?.description || "No se pudo eliminar el dispositivo.",
        "error"
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <section className="mb-7 flex flex-col justify-between gap-5 rounded-3xl border border-slate-800/90 bg-gradient-to-br from-slate-900 to-slate-900/70 p-6 shadow-xl shadow-black/20 sm:flex-row sm:items-end sm:p-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-blue-300">
            Centro de control
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Tus dispositivos
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">
            Consulta en un solo lugar la conexión, el rendimiento y la información de cada equipo.
          </p>
          <DesktopAppDownload />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
          <p className="w-full text-xs text-slate-400 sm:w-auto sm:text-right" aria-live="polite">
            {refreshing && !lastUpdated
              ? "Sincronizando..."
              : lastUpdated
                ? `Actualizado a las ${formatTime(lastUpdated)}`
                : "Esperando datos"}
          </p>
          <Link
            to="/dashboard/map"
            className="flex-1 whitespace-nowrap rounded-xl border border-cyan-800/70 bg-cyan-950/40 px-4 py-2.5 text-center text-sm font-semibold text-cyan-200 transition hover:border-cyan-500/60 hover:bg-cyan-950/70 sm:flex-none"
          >
            Mapa general
          </Link>
          <button
            type="button"
            onClick={refreshDeviceList}
            disabled={refreshing}
            className="flex-1 whitespace-nowrap rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-blue-400/50 hover:bg-slate-700 disabled:opacity-50 sm:flex-none"
          >
            {refreshing ? "Actualizando..." : "Actualizar"}
          </button>
        </div>
      </section>

      {loadError && (
        <p role="status" className="mb-5 rounded-xl border border-amber-800/60 bg-amber-950/40 px-4 py-3 text-sm text-amber-200">
          {loadError}
        </p>
      )}

      <section aria-label="Resumen de dispositivos" className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: "Dispositivos registrados",
            value: devices.length,
            accent: "text-blue-200",
            dot: "bg-blue-400",
          },
          {
            label: "Activos",
            value: devices.filter(isOnline).length,
            accent: "text-emerald-300",
            dot: "bg-emerald-400",
          },
          {
            label: "Desconectados",
            value: devices.filter((device) => !isOnline(device)).length,
            accent: "text-slate-300",
            dot: "bg-slate-500",
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="flex items-center gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 px-5 py-4 shadow-lg shadow-black/10"
          >
            <span className={`h-2.5 w-2.5 rounded-full ${stat.dot}`} />
            <div>
              <p className="text-xs font-medium text-slate-400">{stat.label}</p>
              <p className={`mt-1 text-2xl font-semibold tabular-nums ${stat.accent}`}>
                {stat.value}
              </p>
            </div>
          </div>
        ))}
      </section>

      {loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center text-slate-400">
          Cargando dispositivos...
        </div>
      ) : devices.length === 0 ? (
        loadError ? null : <EmptyState />
      ) : (
        <DevicesGrid
          devices={sortedDevices}
          onDeviceSaved={handleDeviceSaved}
          onDeviceDeleted={setDeviceToDelete}
        />
      )}

      {deviceToDelete ? (
        <ConfirmDialog
          title={`¿Eliminar ${getDeviceName(deviceToDelete)}?`}
          message="Dejará de aparecer en tu panel y en el mapa. Si el agente o la app siguen activos en ese equipo, se registrará de nuevo."
          confirmLabel="Eliminar"
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setDeviceToDelete(null)}
        />
      ) : null}
    </main>
  );
}

export default Dashboard;
