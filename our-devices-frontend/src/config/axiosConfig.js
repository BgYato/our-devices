import axios from "axios";
import { getActiveUser, userManager } from "./oidc";

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

let isRedirecting = false;

axiosInstance.interceptors.request.use(async (config) => {
  const user = await getActiveUser();
  if (!user) {
    if (!isRedirecting) {
      isRedirecting = true;
      await userManager.removeUser();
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
    if (error.response?.status === 401 && error.config) {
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
