import { lazy } from "react";

const RELOAD_FLAG = "od:chunk-reload";

// sessionStorage puede lanzar (almacenamiento bloqueado); sin él no se reintenta.
const storage = {
  get: () => {
    try {
      return sessionStorage.getItem(RELOAD_FLAG);
    } catch {
      return "blocked";
    }
  },
  set: () => {
    try {
      sessionStorage.setItem(RELOAD_FLAG, "1");
    } catch {
      /* sin almacenamiento */
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem(RELOAD_FLAG);
    } catch {
      /* sin almacenamiento */
    }
  },
};

/**
 * Como React.lazy, pero si la descarga del módulo falla (lo normal tras un despliegue:
 * la pestaña abierta pide chunks con hashes que ya no existen) recarga la página una vez
 * para traer el index.html nuevo. Si vuelve a fallar, deja que lo maneje el ErrorBoundary.
 */
export default function lazyWithReload(importer) {
  return lazy(async () => {
    try {
      const module = await importer();
      storage.clear();
      return module;
    } catch (error) {
      if (!storage.get()) {
        storage.set();
        window.location.reload();
        return new Promise(() => {}); // la página se está recargando
      }
      storage.clear();
      throw error;
    }
  });
}
