import { Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import ErrorBoundary from "./ErrorBoundary";
import PageLoader from "./PageLoader";
import Navbar from "./Navbar";

/** Estructura común de las páginas autenticadas: navbar fijo y contenido. */
export default function AppShell() {
  const { pathname } = useLocation();

  return (
    <div className="min-h-dvh bg-[#080e1a] text-slate-100">
      <Navbar />
      {/* key: al navegar a otra página se descarta el error anterior */}
      <ErrorBoundary key={pathname}>
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
