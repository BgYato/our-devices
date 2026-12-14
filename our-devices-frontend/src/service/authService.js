import axiosInstance from "../config/axiosConfig";
import { markSignedOut, userManager } from "../config/oidc";

export const getCurrentUser = async () => {
  try {
    const response = await axiosInstance.get("/users/me");
    return response.data;
  } catch (error) {
    throw error.response?.data || { message: "No se pudo obtener el usuario" };
  }
};

/** Cierra la sesión aquí y en Cuenta bgyato; al volver a /login no se intenta entrar solo. */
export const logout = () => {
  markSignedOut();
  return userManager.signoutRedirect();
};
