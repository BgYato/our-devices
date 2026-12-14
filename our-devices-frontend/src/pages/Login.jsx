import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { login } from "../service/authService";
import LoadingButton from "../components/ui/LoadingButton";
import { useToast } from "../hooks/useToast";

const NOTICES = {
  emailChanged: "Tu correo se actualizó. Inicia sesión con el correo nuevo.",
  accountDeleted: "Tu cuenta fue eliminada.",
};

function Login() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const notice = location.state?.sessionExpired
    ? "Tu sesión expiró. Inicia sesión de nuevo para continuar."
    : NOTICES[location.state?.notice];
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
    <main className="flex min-h-dvh items-center justify-center bg-[#080e1a] bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.18),transparent_60%)] text-slate-100 px-4 py-8">
      <section className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl backdrop-blur-md sm:p-8">
        <div
          aria-hidden="true"
          className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-blue-400 to-cyan-500 text-base font-black text-slate-950"
        >
          OD
        </div>
        <h1 className="text-center text-3xl font-bold text-white">Our Devices</h1>
        <p className="mb-8 mt-2 text-center text-sm text-slate-400">
          Inicia sesión para ver tus dispositivos.
        </p>

        {notice && (
          <p
            role="status"
            className="mb-6 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
          >
            {notice}
          </p>
        )}

        <form className="space-y-6" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="login-identifier" className="block text-sm font-medium text-slate-300">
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
              className="mt-1 w-full px-4 py-2 bg-slate-950/60 text-slate-100 border border-slate-800 rounded-lg outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-medium text-slate-300">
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
              className="mt-1 w-full px-4 py-2 bg-slate-950/60 text-slate-100 border border-slate-800 rounded-lg outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <LoadingButton type="submit" isLoading={loading}>
            Iniciar sesión
          </LoadingButton>
        </form>
        <p className="mt-6 text-center text-sm text-slate-300">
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
