import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import useCurrentUser from "../hooks/useCurrentUser";
import { logout } from "../service/authService";
import { useToast } from "../hooks/useToast";
import UserMenu from "./UserMenu";

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { user } = useCurrentUser();
  const { addToast } = useToast();
  const location = useLocation();
  const menuId = useId();
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(" ");
  const initials = (user?.firstName || user?.username || "U").slice(0, 1).toUpperCase();

  // Cerrar el menú al navegar.
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Cerrar con clic fuera o Escape.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setMenuOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error("No se pudo cerrar sesión con Cuenta bgyato.", error);
      addToast("No se pudo cerrar sesión con Cuenta bgyato.", "error");
    }
  };

  return (
    <nav className="sticky top-0 z-[1100] flex items-center justify-between border-b border-slate-800 bg-slate-950/85 px-4 py-3 backdrop-blur-xl sm:px-8">
      <Link to="/dashboard" className="flex items-center gap-3 rounded-xl" aria-label="Our Devices, ir al panel">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-400 to-cyan-500 text-sm font-black text-slate-950"
        >
          OD
        </span>
        <span>
          <span className="block text-sm font-bold tracking-wide text-white">Our Devices</span>
          <span className="hidden text-[11px] uppercase tracking-[0.18em] text-slate-400 sm:block">
            Monitor de dispositivos
          </span>
        </span>
      </Link>

      <div ref={containerRef} className="relative">
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          aria-label="Abrir menú de usuario"
          onClick={() => setMenuOpen((open) => !open)}
          className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 transition hover:border-slate-600"
        >
          <span className="hidden text-right sm:block">
            <span className="block text-sm font-medium text-slate-200">
              {user ? fullName || user.username : "Cargando..."}
            </span>
            <span className="block text-xs text-slate-400">
              {user?.username ? `@${user.username}` : ""}
            </span>
          </span>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-400/15 font-semibold text-blue-200 ring-1 ring-blue-300/20">
            {initials}
          </span>
        </button>

        {menuOpen && <UserMenu id={menuId} user={user} onLogout={handleLogout} />}
      </div>
    </nav>
  );
}

export default Navbar;
