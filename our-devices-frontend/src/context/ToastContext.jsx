import { useCallback, useMemo, useRef, useState } from "react";
import { ToastContext } from "./toastContext";

const DURATION_MS = { success: 3000, info: 3000, error: 6000 };
const EXIT_ANIMATION_MS = 300;

const TONE_CLASSES = {
  success: "border-emerald-500/40 bg-emerald-950/90 text-emerald-100",
  error: "border-red-500/40 bg-red-950/90 text-red-100",
  info: "border-blue-500/40 bg-slate-900/95 text-slate-100",
};

export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, visible: false } : t)));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, EXIT_ANIMATION_MS);
  }, []);

  const addToast = useCallback(
    (message, type = "info") => {
      nextId.current += 1;
      const id = nextId.current;
      setToasts((prev) => [...prev, { id, message, type, visible: true }]);
      window.setTimeout(() => dismissToast(id), DURATION_MS[type] ?? DURATION_MS.info);
    },
    [dismissToast]
  );

  const value = useMemo(() => ({ addToast }), [addToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 top-4 z-[2000] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 sm:top-5"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.type === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl shadow-black/30 backdrop-blur transition-all duration-300 ${
              toast.visible ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0"
            } ${TONE_CLASSES[toast.type] ?? TONE_CLASSES.info}`}
          >
            <p className="flex-1">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Cerrar notificación"
              className="-mr-1 rounded px-1 leading-none opacity-70 transition hover:opacity-100"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
