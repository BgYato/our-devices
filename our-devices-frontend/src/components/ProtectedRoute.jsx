import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { userManager } from "../config/oidc";

const ProtectedRoute = () => {
  const [authenticated, setAuthenticated] = useState(null);

  useEffect(() => {
    let active = true;
    userManager.getUser()
      .then((user) => {
        if (active) setAuthenticated(Boolean(user && !user.expired && user.access_token));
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

  if (!authenticated) return <Navigate to="/login" replace />;

  return <Outlet />;
};

export default ProtectedRoute;
