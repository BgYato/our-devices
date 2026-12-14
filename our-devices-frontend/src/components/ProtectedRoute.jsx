import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { getActiveUser } from "../config/oidc";

const ProtectedRoute = () => {
  const [authenticated, setAuthenticated] = useState(null);
  const location = useLocation();

  useEffect(() => {
    let active = true;
    getActiveUser()
      .then((user) => {
        if (active) setAuthenticated(Boolean(user));
      })
      .catch(() => {
        if (active) setAuthenticated(false);
      });

    return () => {
      active = false;
    };
  }, []);

  if (authenticated === null) {
    return <div className="p-8 text-center text-slate-400">Verificando acceso…</div>;
  }

  // Tras iniciar sesión se vuelve a la página pedida.
  if (!authenticated) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

  return <Outlet />;
};

export default ProtectedRoute;
