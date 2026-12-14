import { useCallback, useEffect, useRef, useState } from "react";
import { getRemoteSession } from "../service/deviceService";
import { getDeviceName } from "../utils/device";

/** Origen de MeshCentral configurado al compilar; la CSP (frame-src) solo permite este. */
const REMOTE_ORIGIN = (() => {
  try {
    return new URL(import.meta.env.VITE_REMOTE_ACCESS_URL || "").origin;
  } catch {
    return null;
  }
})();

/** Si el inicio de sesión no termina en este tiempo, se muestra lo que haya (p. ej. el aviso de Cuenta bgyato). */
const SIGN_IN_TIMEOUT_MS = 12000;

const errorMessage = (error) =>
  error?.response?.data?.description ||
  (error?.response?.status === 503
    ? "El acceso remoto no está configurado en el servidor."
    : "No se pudo abrir el acceso remoto. Intenta de nuevo.");

/** Solo se enmarca MeshCentral: nunca una URL de otro origen, aunque venga del servidor. */
function safeRemoteUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") return null;
    if (REMOTE_ORIGIN && parsed.origin !== REMOTE_ORIGIN) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Escritorio remoto del equipo dentro de Our Devices (MeshCentral en un iframe).
 *
 * MeshCentral pierde el equipo pedido al iniciar sesión, así que primero se carga /auth-oidc (con la
 * sesión de Cuenta bgyato pasa de largo) y, cuando vuelve a MeshCentral, se abre el equipo. Son dos
 * cargas del iframe: la página de retorno del login y la portada de MeshCentral.
 */
export default function RemoteDesktop({ device, onClose }) {
  const [phase, setPhase] = useState("loading"); // loading | signin | ready | error
  const [message, setMessage] = useState("");
  const [src, setSrc] = useState(null);
  const [deviceUrl, setDeviceUrl] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const loads = useRef(0);
  const session = useRef(null);
  const closeRef = useRef(null);

  // 1) Pide el enlace al backend y arranca el inicio de sesión en el iframe.
  useEffect(() => {
    let cancelled = false;
    loads.current = 0;
    setPhase("loading");
    setMessage("");
    setSrc(null);
    getRemoteSession(device.id)
      .then((data) => {
        if (cancelled) return;
        const url = safeRemoteUrl(data?.url);
        if (!url) {
          setPhase("error");
          setMessage(data?.description || "El servidor devolvió un enlace de acceso remoto no válido.");
          return;
        }
        session.current = data;
        setDeviceUrl(data.needsLogin ? null : url.toString());
        setSrc(`${url.origin}/auth-oidc`);
        setPhase("signin");
      })
      .catch((error) => {
        if (cancelled) return;
        setPhase("error");
        setMessage(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [device.id, attempt]);

  // 2) Si el inicio de sesión no avanza (sin sesión en Cuenta bgyato, acceso denegado...), muestra el iframe.
  useEffect(() => {
    if (phase !== "signin") return undefined;
    const timer = setTimeout(() => setPhase("ready"), SIGN_IN_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase, attempt]);

  // 3) De vuelta en MeshCentral: abre el equipo (antes, si su cuenta acaba de crearse, se pide el enlace otra vez).
  const handleLoad = useCallback(async () => {
    loads.current += 1;
    if (loads.current !== 2 || phase !== "signin") return;
    if (session.current?.needsLogin) {
      try {
        const data = await getRemoteSession(device.id);
        const url = safeRemoteUrl(data?.url);
        if (data?.needsLogin || !url) {
          setMessage(data?.description || "");
          setPhase("ready");
          return;
        }
        setSrc(url.toString());
        setDeviceUrl(url.toString());
      } catch (error) {
        setPhase("error");
        setMessage(errorMessage(error));
        return;
      }
    } else if (deviceUrl) {
      setSrc(deviceUrl);
    }
    setPhase("ready");
  }, [device.id, deviceUrl, phase]);

  // Bloquea el scroll de la página y enfoca "Cerrar". Escape no cierra: el escritorio remoto lo necesita.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previouslyFocused = document.activeElement;
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  const name = getDeviceName(device);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Escritorio remoto de ${name}`}
      className="fixed inset-0 z-[1600] flex flex-col bg-slate-950"
    >
      <header className="flex items-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-100">{name}</p>
          <p className="truncate text-[11px] text-slate-400">Acceso remoto</p>
        </div>
        <button
          type="button"
          onClick={() => setAttempt((value) => value + 1)}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition hover:border-slate-500 hover:bg-slate-800"
        >
          Reintentar
        </button>
        {deviceUrl ? (
          <a
            href={deviceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 sm:inline-block"
          >
            Abrir en pestaña nueva
          </a>
        ) : null}
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="rounded-lg border border-red-900/70 bg-red-950/40 px-3 py-1.5 text-sm font-medium text-red-200 transition hover:bg-red-950/70"
        >
          Cerrar
        </button>
      </header>

      {message && phase !== "error" ? (
        <p className="border-b border-amber-900/60 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">{message}</p>
      ) : null}

      <div className="relative flex-1">
        {src ? (
          <iframe
            key={attempt}
            title={`Escritorio remoto de ${name}`}
            src={src}
            onLoad={handleLoad}
            allow="clipboard-read; clipboard-write; fullscreen"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full border-0 bg-white"
          />
        ) : null}

        {phase === "loading" || phase === "signin" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950 text-slate-300">
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-slate-600 border-t-blue-400" aria-hidden="true" />
            <p className="text-sm">{phase === "loading" ? "Preparando el acceso remoto…" : "Iniciando sesión en el acceso remoto…"}</p>
          </div>
        ) : null}

        {phase === "error" ? (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <div className="max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center">
              <p className="text-base font-semibold text-slate-100">No se pudo abrir el escritorio remoto</p>
              <p className="mt-2 text-sm text-slate-400">{message}</p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
