import { Navigate, Outlet } from "react-router-dom";
import { hasValidSession } from "../utils/session";

/** Login y registro: con una sesión válida no tiene sentido mostrarlos. */
export default function PublicOnlyRoute() {
  return hasValidSession() ? <Navigate to="/dashboard" replace /> : <Outlet />;
}
