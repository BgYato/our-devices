import { lazy, Suspense, useState } from "react";
import { hasRemoteAccess } from "../utils/device";

const RemoteDesktop = lazy(() => import("./RemoteDesktop"));

/** Botón "Conectar": abre el escritorio remoto del equipo aquí mismo, en el navegador. */
export function ConnectButton({ device, className = "" }) {
  const [open, setOpen] = useState(false);
  if (!hasRemoteAccess(device)) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`rounded-lg border border-emerald-800/70 bg-emerald-950/30 px-3 py-2 text-center text-sm font-medium text-emerald-200 transition hover:bg-emerald-950/60 ${className}`}
        title="Abre el escritorio de este equipo aquí mismo"
      >
        Conectar
      </button>
      {open ? (
        <Suspense fallback={null}>
          <RemoteDesktop device={device} onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}

/** Sección del detalle del equipo. */
export default function RemoteAccess({ device }) {
  if (!hasRemoteAccess(device)) return null;
  return (
    <section className="mt-4 border-t border-slate-800 pt-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-blue-300">Acceso remoto</h3>
      <ConnectButton device={device} className="mt-2 w-full" />
      <p className="mt-2 text-xs text-slate-400">
        El escritorio se abre aquí mismo, sin instalar nada en este equipo. También tienes terminal y archivos en el
        menú del acceso remoto.
      </p>
    </section>
  );
}
