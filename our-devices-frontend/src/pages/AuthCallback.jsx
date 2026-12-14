import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { NEEDS_INTERACTION, safeReturnTo, userManager } from "../config/oidc";

function AuthCallback() {
  const navigate = useNavigate();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    userManager.signinRedirectCallback()
      .then((user) => navigate(safeReturnTo(user?.state?.returnTo), { replace: true }))
      .catch((error) => {
        const returnTo = safeReturnTo(error?.state?.returnTo);
        const state = returnTo === "/dashboard" ? undefined : { from: returnTo };
        // Inicio silencioso sin sesión en Cuenta bgyato: se muestra el botón, sin error.
        if (NEEDS_INTERACTION.includes(error?.error)) {
          navigate("/login?manual=1", { replace: true, state });
          return;
        }
        if (error?.error === "access_denied") {
          const message = error.error_description || "Tu cuenta no tiene acceso a Our Devices.";
          navigate(`/login?manual=1&error=${encodeURIComponent(message)}`, { replace: true, state });
          return;
        }
        setFailed(true);
      });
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
