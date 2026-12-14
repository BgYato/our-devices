import axiosInstance from "../config/axiosConfig";
import { userManager } from "../config/oidc";

export const getCurrentUser = async () => {
  try {
    const response = await axiosInstance.get("/users/me");
    return response.data;
  } catch (error) {
    throw error.response?.data || { message: "No se pudo obtener el usuario" };
  }
};

export const logout = () => userManager.signoutRedirect();
