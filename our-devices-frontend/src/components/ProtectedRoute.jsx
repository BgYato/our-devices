import { Navigate, Outlet } from "react-router-dom";
import { clearSession, getToken, hasValidSession } from "../utils/session";

const ProtectedRoute = () => {
  if (!hasValidSession()) {
    const hadToken = Boolean(getToken());
    clearSession();
    return <Navigate to="/login" replace state={hadToken ? { sessionExpired: true } : undefined} />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
