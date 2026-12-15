import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getRemoteSession } from "../service/deviceService";
import { getDeviceName } from "../utils/device";
import RemoteToolbar from "./RemoteToolbar";

/** Origen de MeshCentral configurado al compilar; la CSP (frame-src) solo permite este. */
const REMOTE_ORIGIN = (() => {
  try {
    return new URL(import.meta.env.VITE_REMOTE_ACCESS_URL || "").origin;
  } catch {
    return null;
  }
})();

/** Si MeshCentral no informa del estado (script antiguo o bloqueado) en este tiempo, se muestra el iframe tal cual. */
const REMOTE_STATUS_TIMEOUT_MS = 20000;

/** Si el inicio de sesión no termina en este tiempo, se muestra lo que haya (p. ej. el aviso de Cuenta bgyato). */
const SIGN_IN_TIMEOUT_MS = 12000;
const REMOTE_AUTHED_KEY = "od:remote-authed";
/** Pasos que se ven bajo la animación de carga. */
const STEPS = ["Preparando", "Sesión", "Equipo", "Escritorio"];

const errorMessage = (error) =>
  error?.response?.data?.description ||
  (error?.response?.status === 503
    ? "El acceso remoto no está configurado en el servidor."
    : "No se pudo abrir el acceso remoto. Intenta de nuevo.");

function isRemoteAuthed(origin) {
  try {
    return sessionStorage.getItem(REMOTE_AUTHED_KEY) === origin;
  } catch {
    return false;
  }
}

function markRemoteAuthed(origin) {
  try {
    sessionStorage.setItem(REMOTE_AUTHED_KEY, origin);
  } catch {
    // sessionStorage puede estar deshabilitado en contextos restringidos.
  }
}

function clearRemoteAuthed() {
  try {
    sessionStorage.removeItem(REMOTE_AUTHED_KEY);
  } catch {
    // noop
  }
}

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
 * MeshCentral dentro del iframe: oculta su cabecera, pie, barra lateral y botón atrás (1+4+16+32).
 * Nuestro script de MeshCentral (remote-access/web/public/scripts/ourdevices-connect.js) con:
 *   odconnect=1  pulsa "Conectar" al abrir el equipo;
 *   odkiosk=1    deja solo el escritorio (si no logra conectar, vuelve a la interfaz normal);
 *   odparent     origen de esta web: le avisa del estado de la conexión y atiende Ctrl+Alt+Supr y reconectar.
 */
const EMBED_HIDE_FLAGS = "53";

/** Ids de MeshCentral: base64 con @ y $ en lugar de + y /. */
const MESH_ID = /^[A-Za-z0-9@$]+$/;

/**
 * URL del equipo en MeshCentral, armada a mano: MeshCentral descarta cualquier parámetro que lleve "%",
 * y URLSearchParams codifica @ y $ (%40, %24), con lo que se abría el escritorio sin ningún equipo.
 */
function meshDeviceUrl(url, { embed = false } = {}) {
  const node = url.searchParams.get("gotonode") || "";
  if (!MESH_ID.test(node)) return url.toString();
  const viewmode = url.searchParams.get("viewmode") || "11";
  const base = `${url.origin}/?gotonode=${node}&viewmode=${encodeURIComponent(viewmode)}`;
  // Sin codificar: odparent es un origen (https://host), válido tal cual en la query.
  return embed ? `${base}&hide=${EMBED_HIDE_FLAGS}&odconnect=1&odkiosk=1&odparent=${window.location.origin}` : base;
}

const toEmbedUrl = (url) => meshDeviceUrl(url, { embed: true });

/**
 * Escritorio remoto del equipo dentro de Our Devices (MeshCentral en un iframe).
 *
 * Se renderiza en un portal sobre document.body para que los transform/overflow de las tarjetas no
 * atrapen el `position: fixed`. MeshCentral pierde `?gotonode=...` al pasar por `/auth-oidc`, así que
 * la primera vez en la pestaña inicia sesión vía `/auth-oidc` (302 -> Cuenta bgyato -> callback -> `/`,
 * una sola carga del iframe cuando ya hay sesión) y al terminar navega directo al equipo.
 */
export default function RemoteDesktop({ device, onClose }) {
  const [phase, setPhase] = useState("loading"); // loading | signin | opening | ready | error
  const [message, setMessage] = useState("");
  const [src, setSrc] = useState(null);
  const [deviceUrl, setDeviceUrl] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const session = useRef(null);
  const pendingDeviceRedirect = useRef(false);
  const requestToken = useRef(0);
  const closeRef = useRef(null);
  const iframeRef = useRef(null);
  // Estado de la conexión que informa MeshCentral: idle | loading | connecting | connected | disconnected | failed | unknown
  const [remote, setRemote] = useState({ state: "idle", reason: "" });
  // Latencia, duración y control; y respuestas del portapapeles (objetos nuevos en cada mensaje, para que se noten).
  const [stats, setStats] = useState(null);
  const [remoteClipboard, setRemoteClipboard] = useState(null);
  const [clipboardSet, setClipboardSet] = useState(null);
  const remoteOrigin = (() => {
    try {
      return src ? new URL(src).origin : null;
    } catch {
      return null;
    }
  })();
  const showingDevice = Boolean(src && src.includes("odconnect=1"));

  // Mensajes de nuestro script de MeshCentral: solo del iframe y de su origen.
  useEffect(() => {
    const onMessage = (event) => {
      if (!remoteOrigin || event.origin !== remoteOrigin) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data;
      if (!data || data.source !== "ourdevices-remote") return;
      if (data.type === "state") {
        setRemote({ state: String(data.state || ""), reason: typeof data.reason === "string" ? data.reason : "" });
      } else if (data.type === "stats") {
        setStats({
          latency: Number.isFinite(data.latency) ? data.latency : null,
          seconds: Number.isFinite(data.seconds) ? data.seconds : 0,
          control: data.control !== false,
        });
      } else if (data.type === "clipboard") {
        setRemoteClipboard({ text: typeof data.text === "string" ? data.text : "", error: Boolean(data.error) });
      } else if (data.type === "clipboard-set") {
        setClipboardSet({ success: data.success !== false });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [remoteOrigin]);

  // Cada carga del equipo empieza sin estado.
  useEffect(() => {
    setRemote({ state: "idle", reason: "" });
    setStats(null);
  }, [src, attempt]);

  // Si MeshCentral nunca informa (script antiguo), se deja ver el iframe para no tapar nada.
  useEffect(() => {
    if (phase !== "ready" || !showingDevice || remote.state !== "idle") return undefined;
    const timer = setTimeout(() => setRemote((current) => (current.state === "idle" ? { state: "unknown", reason: "" } : current)), REMOTE_STATUS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase, showingDevice, remote.state]);

  const sendToRemote = useCallback(
    (action, extra = {}) => {
      if (!remoteOrigin) return;
      iframeRef.current?.contentWindow?.postMessage({ ...extra, source: "ourdevices", action }, remoteOrigin);
    },
    [remoteOrigin],
  );

  // Pantalla completa del escritorio. En Chrome/Edge además bloquea el teclado (Keyboard Lock): Alt+Tab, Win, Esc...
  // llegan al equipo remoto en vez de a este. Solo lo permite la página principal, por eso se pide aquí y no en el
  // iframe. Para salir hay que mantener Esc (lo indica el navegador).
  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
      return;
    }
    const frame = iframeRef.current;
    if (!frame?.requestFullscreen) return;
    try {
      await frame.requestFullscreen({ navigationUI: "hide" });
      await navigator.keyboard?.lock?.();
    } catch {
      // Sin pantalla completa o sin Keyboard Lock (Firefox, Safari): sigue funcionando, sin capturar esas teclas.
    }
    frame.focus();
  }, []);

  // Al salir de pantalla completa se suelta el teclado.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) navigator.keyboard?.unlock?.();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      navigator.keyboard?.unlock?.();
    };
  }, []);

  const openDeviceUrl = useCallback((url) => {
    markRemoteAuthed(url.origin);
    setMessage("");
    setDeviceUrl(meshDeviceUrl(url));
    setSrc(toEmbedUrl(url));
    setPhase("opening");
  }, []);

  // 1) Pide el enlace al backend y arranca el acceso (o pasa por /auth-oidc si aún no autenticó MeshCentral).
  useEffect(() => {
    const token = ++requestToken.current;
    pendingDeviceRedirect.current = false;
    setPhase("loading");
    setMessage("");
    setSrc(null);
    getRemoteSession(device.id)
      .then((data) => {
        if (requestToken.current !== token) return;
        const url = safeRemoteUrl(data?.url);
        if (!url) {
          setPhase("error");
          setMessage(data?.description || "El servidor devolvió un enlace de acceso remoto no válido.");
          return;
        }
        session.current = data;
        const target = data.needsLogin ? null : meshDeviceUrl(url);
        setDeviceUrl(target);
        if (target && isRemoteAuthed(url.origin)) {
          setSrc(toEmbedUrl(url));
          setPhase("opening");
          return;
        }
        setSrc(`${url.origin}/auth-oidc`);
        setPhase("signin");
      })
      .catch((error) => {
        if (requestToken.current !== token) return;
        setPhase("error");
        setMessage(errorMessage(error));
      });
    return () => {
      requestToken.current += 1;
    };
  }, [device.id, attempt]);

  // 2) Si el inicio de sesión o la carga tardan (sin sesión en Cuenta bgyato, acceso denegado...), muestra el iframe.
  useEffect(() => {
    if (phase !== "signin" && phase !== "opening") return undefined;
    const timer = setTimeout(() => setPhase("ready"), SIGN_IN_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase, attempt]);

  // 3) Al terminar la carga del iframe: tras /auth-oidc abre el equipo; si aún pide cuenta, deja iniciar sesión y redirige al volver.
  const handleLoad = useCallback(async () => {
    if (phase === "opening") {
      setPhase("ready");
      return;
    }

    const shouldResolveDevice = phase === "signin" || (phase === "ready" && pendingDeviceRedirect.current);
    if (!shouldResolveDevice) return;

    if (session.current?.needsLogin || pendingDeviceRedirect.current) {
      const token = requestToken.current;
      try {
        const data = await getRemoteSession(device.id);
        if (requestToken.current !== token) return;
        const url = safeRemoteUrl(data?.url);
        if (data?.needsLogin || !url) {
          pendingDeviceRedirect.current = true;
          setMessage(data?.description || "");
          setPhase("ready");
          return;
        }
        pendingDeviceRedirect.current = false;
        session.current = data;
        openDeviceUrl(url);
      } catch (error) {
        if (requestToken.current !== token) return;
        pendingDeviceRedirect.current = false;
        setPhase("error");
        setMessage(errorMessage(error));
      }
      return;
    }

    const parsed = safeRemoteUrl(deviceUrl);
    if (parsed) {
      openDeviceUrl(parsed);
      return;
    }
    setPhase("ready");
  }, [device.id, deviceUrl, openDeviceUrl, phase]);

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
  const waitingForDesktop = phase === "ready" && showingDevice && ["idle", "loading", "connecting"].includes(remote.state);
  const loadingText =
    phase === "loading"
      ? "Preparando el acceso remoto…"
      : phase === "signin"
        ? "Iniciando sesión en el acceso remoto…"
        : phase === "opening" || waitingForDesktop
          ? remote.state === "connecting"
            ? "Conectando con el escritorio…"
            : "Abriendo el equipo…"
          : "";
  const stepIndex = phase === "loading" ? 0 : phase === "signin" ? 1 : remote.state === "connecting" ? 3 : 2;
  const iframeKey = `${attempt}-${src?.endsWith("/auth-oidc") ? "auth" : "device"}`;

  return createPortal(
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
          onClick={() => {
            clearRemoteAuthed();
            setAttempt((value) => value + 1);
          }}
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

      {remote.state === "connected" && phase === "ready" ? (
        <RemoteToolbar
          send={sendToRemote}
          stats={stats}
          remoteClipboard={remoteClipboard}
          clipboardSet={clipboardSet}
          onFullscreen={toggleFullscreen}
        />
      ) : null}

      {remote.state === "failed" ? (
        <p className="border-b border-amber-900/60 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
          No se pudo conectar automáticamente{remote.reason ? ` (${remote.reason})` : ""}. Puedes pulsar «Conectar» abajo.
        </p>
      ) : null}

      {message && phase !== "error" ? (
        <p className="border-b border-amber-900/60 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">{message}</p>
      ) : null}

      <div className="relative flex-1">
        {src ? (
          <iframe
            key={iframeKey}
            title={`Escritorio remoto de ${name}`}
            src={src}
            ref={iframeRef}
            onLoad={handleLoad}
            allow="clipboard-read; clipboard-write; fullscreen"
            className="absolute inset-0 h-full w-full border-0 bg-black"
          />
        ) : null}

        {loadingText ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-slate-950 text-slate-300" role="status">
            <div className="relative h-14 w-14" aria-hidden="true">
              <span className="absolute inset-0 animate-ping rounded-full bg-blue-500/20" />
              <span className="absolute inset-0 animate-spin rounded-full border-2 border-slate-700 border-t-blue-400" />
            </div>
            <p className="text-sm">{loadingText}</p>
            <ol className="flex gap-2 text-[11px] text-slate-500" aria-hidden="true">
              {STEPS.map((step, index) => (
                <li key={step} className={index <= stepIndex ? "text-blue-300" : undefined}>
                  {index > 0 ? "· " : ""}
                  {step}
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {remote.state === "disconnected" && phase === "ready" ? (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 p-6">
            <div className="max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center">
              <p className="text-base font-semibold text-slate-100">Se cerró la conexión con el escritorio</p>
              <p className="mt-2 text-sm text-slate-400">El equipo puede haberse apagado, suspendido o rechazado la sesión.</p>
              <button
                type="button"
                onClick={() => {
                  setRemote({ state: "connecting", reason: "" });
                  sendToRemote("connect");
                }}
                className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-500"
              >
                Reconectar
              </button>
            </div>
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
    </div>,
    document.body,
  );
}
