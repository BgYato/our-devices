import { jwtDecode } from "jwt-decode";

const TOKEN_KEY = "token";
const USER_KEY = "userInfo";

export const getToken = () => localStorage.getItem(TOKEN_KEY);

export const isTokenExpired = (token) => {
  try {
    const { exp } = jwtDecode(token);
    return typeof exp === "number" ? exp * 1000 <= Date.now() : false;
  } catch {
    return true;
  }
};

/** Hay token y no ha vencido. */
export const hasValidSession = () => {
  const token = getToken();
  return Boolean(token) && !isTokenExpired(token);
};

export const saveSession = (token, user) => {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};

export const clearSession = () => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
};

/** Usuario guardado al iniciar sesión; permite pintar el navbar sin esperar a /users/me. */
export const getStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY)) ?? null;
  } catch {
    return null;
  }
};

export const saveStoredUser = (user) => {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};
