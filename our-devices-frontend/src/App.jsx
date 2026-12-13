import { useState } from "react";
import { oidcConfigured, userManager } from "./config/oidc";

function App() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async () => {
    setLoading(true);
    setError("");

    try {
      await userManager.signinRedirect();
    } catch {
      setError("No se pudo iniciar el acceso con Cuenta bgyato.");
      setLoading(false);
    } finally {
      if (!oidcConfigured) setLoading(false);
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
