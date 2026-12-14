import { useState } from "react";
import { getRustdeskId } from "../utils/device";

/** RustDesk muestra el ID en grupos de 3 dígitos. */
const formatId = (id) => (/^\d+$/.test(id) ? id.replace(/(\d{3})(?=\d)/g, "$1 ") : id);

/** Enlace que abre RustDesk ya apuntando al equipo (necesita RustDesk instalado aquí). */
export function ConnectButton({ device, className = "" }) {
  const id = getRustdeskId(device);
  if (!id) return null;
  return (
    <a
      href={`rustdesk://${id}`}
      className={`rounded-lg border border-emerald-800/70 bg-emerald-950/30 px-3 py-2 text-center text-sm font-medium text-emerald-200 transition hover:bg-emerald-950/60 ${className}`}
      title="Abre RustDesk en este equipo para conectarte"
    >
      Conectar
    </a>
  );
}

/** Sección del detalle: ID, botón y ayuda. */
export default function RemoteAccess({ device }) {
  const [copied, setCopied] = useState(false);
  const id = getRustdeskId(device);
  if (!id) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="mt-4 border-t border-slate-800 pt-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-blue-300">Acceso remoto</h3>
      <p className="mt-2 text-[11px] font-medium uppercase tracking-wide text-slate-400">ID de RustDesk</p>
      <p className="mt-1 font-mono text-base text-slate-100">{formatId(id)}</p>
      <div className="mt-3 flex gap-2">
        <ConnectButton device={device} className="flex-1" />
        <button
          type="button"
          onClick={copy}
          className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-800"
        >
          {copied ? "Copiado" : "Copiar ID"}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-400">
        Necesitas RustDesk instalado en el equipo desde el que te conectas (
        <a href="https://rustdesk.com/download" target="_blank" rel="noreferrer" className="text-blue-300 underline">
          descargar
        </a>
        ). Si «Conectar» no abre nada, copia el ID y pégalo en RustDesk. El equipo remoto te pedirá su
        contraseña de RustDesk o que alguien acepte la conexión.
      </p>
    </section>
  );
}
