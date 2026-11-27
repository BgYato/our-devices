import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { login } from "../service/authService";
import LoadingButton from "../components/ui/LoadingButton";
import { useToast } from "../hooks/useToast";

function Login() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const sessionExpired = Boolean(location.state?.sessionExpired);
  const { addToast } = useToast();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      await login(identifier, password);
      addToast("Inicio de sesión exitoso.", "success");
      navigate("/dashboard");
    } catch (err) {
      addToast(err.description || "Error de autenticación.", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-gray-900 via-blue-950 to-gray-900 px-4 py-8">
      <section className="w-full max-w-sm rounded-2xl border border-gray-700 bg-gray-800/90 p-6 shadow-2xl backdrop-blur-md sm:p-8">
        <h1 className="text-3xl font-bold text-center text-blue-400 mb-8">
          Our Devices
        </h1>

        {sessionExpired && (
          <p
            role="status"
            className="mb-6 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
          >
            Tu sesión expiró. Inicia sesión de nuevo para continuar.
          </p>
        )}

        <form className="space-y-6" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="login-identifier" className="block text-sm font-medium text-gray-300">
              Correo electrónico o nombre de usuario
            </label>
            <input
              id="login-identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              placeholder="usuario@dominio.com"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="mt-1 w-full px-4 py-2 bg-gray-900 text-gray-100 border border-gray-700 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-medium text-gray-300">
              Contraseña
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="********"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full px-4 py-2 bg-gray-900 text-gray-100 border border-gray-700 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <LoadingButton type="submit" isLoading={loading}>
            Iniciar sesión
          </LoadingButton>
        </form>
        <p className="mt-6 text-center text-sm text-gray-300">
          ¿No tienes una cuenta?{" "}
          <Link className="font-semibold text-blue-300 hover:text-blue-200" to="/register">
            Regístrate
          </Link>
        </p>
      </section>
    </main>
  );
}

export default Login;
