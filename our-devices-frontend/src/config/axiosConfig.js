import axios from "axios";
import { navigateTo } from "../utils/navigate";
import { clearSession, getToken, hasValidSession } from "../utils/session";

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

const publicRoutes = [
  { method: "ANY", path: /^\/auth\/.*/ },
  { method: "POST", path: "/users" },
];

const isPublicRoute = (config) => {
  const method = config.method?.toUpperCase();
  const url = config.url?.replace(/^https?:\/\/[^/]+/, "").split("?")[0];

  return publicRoutes.some((route) => {
    const methodMatches = route.method === "ANY" || route.method === method;
    const pathMatches =
      typeof route.path === "string" ? route.path === url : route.path.test(url);
    return methodMatches && pathMatches;
  });
};

/**
 * Cierra la sesión local y lleva al login una sola vez, aunque varias peticiones
 * fallen a la vez (el dashboard y el mapa consultan en paralelo).
 */
const expireSession = () => {
  clearSession();
  if (window.location.pathname !== "/login") {
    navigateTo("/login", { replace: true, state: { sessionExpired: true } });
  }
};

axiosInstance.interceptors.request.use((config) => {
  if (isPublicRoute(config)) {
    return config;
  }

  if (!hasValidSession()) {
    expireSession();
    return Promise.reject(new axios.CanceledError("La sesión expiró."));
  }

  config.headers.Authorization = `Bearer ${getToken()}`;
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    // 401 en una ruta protegida: token inválido, revocado o de un usuario eliminado.
    // skipSessionExpiry: el backend también responde 401 a "contraseña actual incorrecta",
    // que no significa que la sesión haya vencido.
    if (
      error.response?.status === 401 &&
      error.config &&
      !error.config.skipSessionExpiry &&
      !isPublicRoute(error.config)
    ) {
      expireSession();
    }
    return Promise.reject(error);
  }
);

export default axiosInstance;
