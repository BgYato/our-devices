import { Outlet } from "react-router-dom";
import Navbar from "./Navbar";

/** Estructura común de las páginas autenticadas: navbar fijo y contenido. */
export default function AppShell() {
  return (
    <div className="min-h-screen bg-[#080e1a] text-slate-100">
      <Navbar />
      <Outlet />
    </div>
  );
}
