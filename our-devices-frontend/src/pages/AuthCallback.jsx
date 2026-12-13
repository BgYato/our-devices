import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { userManager } from "../config/oidc";

function AuthCallback() {
  const navigate = useNavigate();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    userManager.signinRedirectCallback()
      .then(() => navigate("/dashboard", { replace: true }))
      .catch(() => setFailed(true));
  }, [navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-900 text-gray-100">
      <p role={failed ? "alert" : undefined}>
        {failed ? "No se pudo completar el inicio de sesión. Regresa e inténtalo de nuevo." : "Validando acceso…"}
      </p>
    </div>
  );
}

export default AuthCallback;