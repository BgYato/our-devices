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

export const updateProfile = async (changes) => {
  try {
    const response = await axiosInstance.put("/users/me", changes);
    return response.data;
  } catch (error) {
    throw error.response?.data || { description: "No se pudieron guardar tus datos." };
  }
};
