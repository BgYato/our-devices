import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080e1a] px-4 text-slate-100">
      <div className="max-w-md text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-300">Error 404</p>
        <h1 className="mt-3 text-3xl font-bold text-white">Página no encontrada</h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">
          La dirección no existe o el enlace ya no es válido.
        </p>
        <Link
          to="/dashboard"
          className="mt-6 inline-block rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500"
        >
          Ir a mis dispositivos
        </Link>
      </div>
    </main>
  );
}
