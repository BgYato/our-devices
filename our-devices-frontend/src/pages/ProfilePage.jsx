import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getCurrentUser } from "../service/authService";
import AlertSettingsCard from "../components/AlertSettingsCard";

function ProfilePage() {
  const [user, setUser] = useState(null);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((profile) => {
        if (active) setUser(profile);
      })
      .catch(() => {
        if (active) setError("No se pudo cargar el perfil.");
      });
    return () => { active = false; };
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-blue-950 to-gray-900 text-gray-100">
      <header className="flex items-center justify-between px-6 py-4 bg-gray-800/70 border-b border-gray-700">
        <h1 className="text-xl font-bold text-blue-300">Our Devices</h1>
        <button
          onClick={() => navigate("/dashboard")}
          className="px-4 py-2 text-sm font-medium bg-gray-700 hover:bg-gray-600 rounded-lg transition"
        >
          Volver al dashboard
        </button>
      </header>

      <main className="max-w-3xl mx-auto p-6">
        <h2 className="text-2xl font-semibold text-blue-200 mb-6">Mi perfil</h2>
        {error ? (
          <p role="alert" className="text-red-300">{error}</p>
        ) : !user ? (
          <p className="text-gray-300">Cargando perfil…</p>
        ) : (
          <dl className="divide-y divide-gray-700 border-y border-gray-700">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 py-4">
              <dt className="text-gray-400">Nombre</dt>
              <dd className="sm:col-span-2">{[user.firstName, user.lastName].filter(Boolean).join(" ") || "No disponible"}</dd>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 py-4">
              <dt className="text-gray-400">Usuario</dt>
              <dd className="sm:col-span-2">{user.username || "No disponible"}</dd>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 py-4">
              <dt className="text-gray-400">Correo</dt>
              <dd className="sm:col-span-2">{user.email || "Sin correo confirmado en Cuenta bgyato"}</dd>
            </div>
          </dl>
        )}

        <section className="mt-10" aria-labelledby="alerts-title">
          <h2 id="alerts-title" className="text-2xl font-semibold text-blue-200 mb-2">Alertas</h2>
          <p className="mb-6 text-gray-400">
            Te avisamos si un dispositivo deja de reportar o se está quedando sin batería.
          </p>
          <AlertSettingsCard />
        </section>
      </main>
    </div>
  );
}

export default ProfilePage;