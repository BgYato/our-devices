import { Component } from "react";

/** Evita la pantalla en blanco: si un componente falla al renderizar, ofrece recargar. */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Error no controlado en la interfaz:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div role="alert" className="flex min-h-[60dvh] items-center justify-center px-4 py-12 text-slate-100">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-bold text-white">Algo salió mal</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            La página no se pudo mostrar. Recarga para intentarlo de nuevo; si sigue
            pasando, vuelve al panel.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500"
            >
              Recargar
            </button>
            <a
              href="/dashboard"
              className="rounded-xl border border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-slate-800"
            >
              Ir al panel
            </a>
          </div>
        </div>
      </div>
    );
  }
}
