import axios from "axios";
import { userManager } from "./oidc";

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

let isRedirecting = false;

axiosInstance.interceptors.request.use(async (config) => {
  if (isPublicRoute(config)) return config;

  const user = await userManager.getUser();
  if (!user || user.expired || !user.access_token) {
    if (!isRedirecting) {
      isRedirecting = true;
      if (user?.expired) await userManager.removeUser();
      window.location.assign("/login");
    }
    return Promise.reject(new axios.CanceledError("La sesión expiró."));
  }

  config.headers.Authorization = `Bearer ${user.access_token}`;
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (
      error.response?.status === 401 &&
      error.config &&
      !isPublicRoute(error.config)
    ) {
      if (!isRedirecting) {
        isRedirecting = true;
        await userManager.removeUser();
        window.location.assign("/login");
      }
    }
    return Promise.reject(error);
  }
);

export default axiosInstance;
