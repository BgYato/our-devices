import { useEffect, useState } from "react";

/**
 * Atajos que se pueden enviar al equipo remoto. Los códigos son los de MeshCentral (0x01 Shift, 0x02 Alt,
 * 0x08 Ctrl, 0x10 Win en el byte alto; la tecla abajo) y deben estar también en la lista de
 * remote-access/web/public/scripts/ourdevices-connect.js, que rechaza cualquier otro.
 */
const SHORTCUTS = [
  { code: 0x00000d, label: "Enter" },
  { code: 0x000009, label: "Tab" },
  { code: 0x0a002e, label: "Ctrl + Alt + Supr" },
  { code: 0x09001b, label: "Ctrl + Shift + Esc", hint: "Administrador de tareas" },
  { code: 0x100000, label: "Win", hint: "Menú Inicio" },
  { code: 0x10004c, label: "Win + L", hint: "Bloquear el equipo" },
  { code: 0x100044, label: "Win + D", hint: "Mostrar el escritorio" },
  { code: 0x100045, label: "Win + E", hint: "Explorador de archivos" },
  { code: 0x100052, label: "Win + R", hint: "Ejecutar" },
  { code: 0x100049, label: "Win + I", hint: "Configuración" },
  { code: 0x020009, label: "Alt + Tab", hint: "Cambiar de ventana" },
  { code: 0x020073, label: "Alt + F4", hint: "Cerrar la ventana" },
  { code: 0x08001b, label: "Ctrl + Esc" },
  { code: 0x00002c, label: "Impr Pant" },
  { code: 0x00001b, label: "Esc" },
];

const MAX_TYPE = 2000;
const MAX_CLIP = 65535;

const buttonClass =
  "rounded-lg border px-3 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50";
const idleClass = "border-slate-700 text-slate-300 hover:border-slate-500 hover:bg-slate-800";
const activeClass = "border-blue-500 bg-blue-950/60 text-blue-100";

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

function latencyClass(ms) {
  if (ms == null) return "bg-slate-500";
  if (ms < 100) return "bg-emerald-400";
  if (ms < 250) return "bg-amber-400";
  return "bg-red-400";
}

/**
 * Herramientas del escritorio remoto, bajo la cabecera, cuando ya está conectado:
 * atajos, portapapeles, escribir texto, solo ver / controlar e indicador de latencia y duración.
 */
export default function RemoteToolbar({ send, stats, remoteClipboard, clipboardSet, onFullscreen }) {
  const [panel, setPanel] = useState(null);
  const control = stats?.control !== false;

  const toggle = (name) => setPanel((current) => (current === name ? null : name));

  return (
    <div className="border-b border-slate-800 bg-slate-900/80">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5">
        <button type="button" onClick={() => toggle("keys")} className={`${buttonClass} ${panel === "keys" ? activeClass : idleClass}`}>
          Teclas
        </button>
        <button type="button" onClick={() => toggle("clipboard")} className={`${buttonClass} ${panel === "clipboard" ? activeClass : idleClass}`}>
          Portapapeles
        </button>
        <button type="button" onClick={() => toggle("type")} className={`${buttonClass} ${panel === "type" ? activeClass : idleClass}`}>
          Escribir texto
        </button>
        <button
          type="button"
          onClick={() => send("control", { enabled: !control })}
          aria-pressed={!control}
          title={control ? "Pasar a solo ver: el mouse y el teclado no llegan al equipo" : "Volver a controlar el equipo"}
          className={`${buttonClass} ${control ? idleClass : "border-amber-600 bg-amber-950/50 text-amber-100"}`}
        >
          {control ? "Controlando" : "Solo ver"}
        </button>
        <button
          type="button"
          onClick={onFullscreen}
          title="En Chrome y Edge, en pantalla completa Alt+Tab, Win y Esc van al equipo remoto. Para salir, mantén pulsado Esc."
          className={`${buttonClass} ${idleClass}`}
        >
          Pantalla completa
        </button>

        <div className="ml-auto flex items-center gap-2 text-[11px] tabular-nums text-slate-400" aria-label="Estado de la conexión">
          <span className={`h-2 w-2 rounded-full ${latencyClass(stats?.latency)}`} aria-hidden="true" />
          <span>{stats?.latency != null ? `${stats.latency} ms` : "— ms"}</span>
          <span aria-hidden="true">·</span>
          <span title="Duración de la sesión">{formatDuration(stats?.seconds)}</span>
        </div>
      </div>

      {panel === "keys" ? <KeysPanel send={send} /> : null}
      {panel === "clipboard" ? <ClipboardPanel send={send} remoteClipboard={remoteClipboard} clipboardSet={clipboardSet} /> : null}
      {panel === "type" ? <TypePanel send={send} onDone={() => setPanel(null)} /> : null}
    </div>
  );
}

function KeysPanel({ send }) {
  return (
    <div className="flex flex-wrap gap-1.5 border-t border-slate-800 px-3 py-2">
      {SHORTCUTS.map((shortcut) => (
        <button
          key={shortcut.code}
          type="button"
          title={shortcut.hint}
          onClick={() => send("keys", { code: shortcut.code })}
          className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-blue-500 hover:text-white"
        >
          {shortcut.label}
        </button>
      ))}
    </div>
  );
}

function ClipboardPanel({ send, remoteClipboard, clipboardSet }) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");

  // Lo que llega del equipo remoto se pone en el cuadro y, si el navegador lo permite, en tu portapapeles.
  useEffect(() => {
    if (!remoteClipboard) return;
    if (remoteClipboard.error) {
      setStatus("No se pudo leer el portapapeles del equipo.");
      return;
    }
    setText(remoteClipboard.text);
    navigator.clipboard
      ?.writeText(remoteClipboard.text)
      .then(() => setStatus("Copiado del equipo a tu portapapeles."))
      .catch(() => setStatus("Traído del equipo. Cópialo desde el cuadro."));
  }, [remoteClipboard]);

  useEffect(() => {
    if (!clipboardSet) return;
    setStatus(clipboardSet.success ? "Enviado al portapapeles del equipo." : "El equipo no aceptó el texto.");
  }, [clipboardSet]);

  const pasteMine = async () => {
    try {
      const value = await navigator.clipboard.readText();
      setText(value.slice(0, MAX_CLIP));
      setStatus("");
    } catch {
      setStatus("El navegador no dejó leer tu portapapeles: pega el texto en el cuadro (Ctrl+V).");
    }
  };

  return (
    <div className="space-y-2 border-t border-slate-800 px-3 py-2">
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value.slice(0, MAX_CLIP))}
        rows={3}
        placeholder="Texto para enviar al equipo, o lo que traigas de él"
        className="w-full resize-none rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setStatus("Leyendo el portapapeles del equipo…");
            send("clipget");
          }}
          className={`${buttonClass} ${idleClass}`}
        >
          Traer del equipo
        </button>
        <button type="button" onClick={pasteMine} className={`${buttonClass} ${idleClass}`}>
          Pegar el mío
        </button>
        <button
          type="button"
          disabled={!text}
          onClick={() => {
            setStatus("Enviando…");
            send("clipset", { text });
          }}
          className={`${buttonClass} border-blue-600 bg-blue-600 text-white hover:bg-blue-500`}
        >
          Enviar al equipo
        </button>
        {status ? <span className="text-[11px] text-slate-400" role="status">{status}</span> : null}
      </div>
    </div>
  );
}

function TypePanel({ send, onDone }) {
  const [text, setText] = useState("");
  const [enter, setEnter] = useState(false);

  return (
    <div className="space-y-2 border-t border-slate-800 px-3 py-2">
      <p className="text-[11px] text-slate-400">
        Se teclea en el equipo tal cual, letra por letra; cada salto de línea es un Enter. Antes, deja el cursor del equipo
        donde va el texto. Útil donde no funciona pegar, como la pantalla de inicio de sesión de Windows.
      </p>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value.slice(0, MAX_TYPE))}
        rows={3}
        placeholder="Texto que se escribirá en el equipo"
        className="w-full resize-none rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!text}
          onClick={() => {
            send("type", { text, enter });
            setText("");
            onDone();
          }}
          className={`${buttonClass} border-blue-600 bg-blue-600 text-white hover:bg-blue-500`}
        >
          Escribir en el equipo
        </button>
        <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
          <input type="checkbox" checked={enter} onChange={(event) => setEnter(event.target.checked)} />
          Pulsar Enter al terminar
        </label>
        <span className="ml-auto text-[11px] text-slate-500">
          {text.length}/{MAX_TYPE}
        </span>
      </div>
    </div>
  );
}
