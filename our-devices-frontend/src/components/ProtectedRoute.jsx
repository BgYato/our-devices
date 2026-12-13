import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { userManager } from "../config/oidc";

const ProtectedRoute = () => {
  const [status, setStatus] = useState("checking");

  useEffect(() => {
    let active = true;
    userManager.getUser().then((user) => {
      if (active) setStatus(user && !user.expired ? "authenticated" : "unauthenticated");
    }).catch(() => {
      if (active) setStatus("unauthenticated");
    });
    return () => { active = false; };
  }, []);

  if (status === "checking") return <div className="min-h-screen bg-gray-900" />;
  if (status !== "authenticated") return <Navigate to="/login" replace />;

  return <Outlet />;
};

export default ProtectedRoute;
