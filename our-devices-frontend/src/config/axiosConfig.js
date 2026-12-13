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
  { method: "GET", path: /^\/users\/validate\/.+$/ },
  { method: "POST", path: "/users/resend-validation" },
];

const isPublicRoute = (config) => {
  const method = config.method?.toUpperCase();
  const url = config.url?.replace(/^https?:\/\/[^/]+/, "");

  return publicRoutes.some((route) => {
    const methodMatches = route.method === "ANY" || route.method === method;
    const pathMatches =
      typeof route.path === "string"
        ? route.path === url
        : route.path.test(url);
    return methodMatches && pathMatches;
  });
};

let isRedirecting = false;

axiosInstance.interceptors.request.use(
  async (config) => {
    if (isPublicRoute(config)) return config;

    const user = await userManager.getUser();
    if (!user || user.expired || !user.access_token) {
      if (!isRedirecting) {
        isRedirecting = true;
        if (user?.expired) await userManager.removeUser();
        window.location.assign("/login");
      }
      return config;
    }

    config.headers.Authorization = `Bearer ${user.access_token}`;
    return config;
  },
  (error) => Promise.reject(error)
);

axiosInstance.interceptors.response.use(undefined, async (error) => {
  if (error.response?.status === 401 && !isRedirecting) {
    isRedirecting = true;
    await userManager.removeUser();
    window.location.assign("/login");
  }
  return Promise.reject(error);
});

export default axiosInstance;
