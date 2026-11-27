import { useEffect, useRef } from "react";

/**
 * Ejecuta `callback` al montar y luego cada `intervalMs` mientras la pestaña esté visible.
 * Con la pestaña oculta no consulta; al volver a mostrarse refresca de inmediato.
 */
export default function useVisiblePolling(callback, intervalMs) {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    let intervalId;
    const run = () => void callbackRef.current();

    const start = () => {
      window.clearInterval(intervalId);
      intervalId = window.setInterval(run, intervalMs);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        run();
        start();
      } else {
        window.clearInterval(intervalId);
      }
    };

    run();
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [intervalMs]);
}
