import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { canTrySilent, oidcConfigured, signIn } from "./config/oidc";

function App() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const returnTo = location.state?.from;
  // Sin "manual" (lo pone el retorno de un intento silencioso fallido) ni cierre de sesión reciente,
  // se intenta entrar directo con la sesión de Cuenta bgyato.
  const [trySilent] = useState(() => oidcConfigured && !params.has("manual") && canTrySilent());
  const [loading, setLoading] = useState(trySilent);
  const [error, setError] = useState(params.get("error") || "");
  const started = useRef(false);

  useEffect(() => {
    if (!trySilent || started.current) return;
    started.current = true;
    signIn({ silent: true, returnTo }).catch(() => setLoading(false));
  }, [trySilent, returnTo]);

  const handleLogin = async () => {
    setLoading(true);
    setError("");
    try {
      await signIn({ returnTo });
    } catch {
      setError("No se pudo iniciar el acceso con Cuenta bgyato.");
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center h-screen bg-gradient-to-br from-gray-900 via-blue-950 to-gray-900">
      <div className="bg-gray-800/90 backdrop-blur-md shadow-2xl rounded-2xl p-8 w-96 border border-gray-700">
        <h1 className="text-3xl font-bold text-center text-blue-400 mb-8">
          Our Devices
        </h1>

        <div className="space-y-4">
          <button
            type="button"
            onClick={handleLogin}
            disabled={!oidcConfigured || loading}
            className="w-full px-4 py-3 bg-blue-500 text-white font-semibold rounded-lg hover:bg-blue-400 disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            {loading ? "Conectando…" : "Continuar con Cuenta bgyato"}
          </button>
          {!oidcConfigured && (
            <p className="text-sm text-amber-300 text-center">
              Falta configurar el emisor OIDC y el identificador de esta aplicación.
            </p>
          )}
          {error && <p role="alert" className="text-sm text-red-300 text-center">{error}</p>}
        </div>
      </div>
    </div>
  );
}

export default App;
