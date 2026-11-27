import axiosInstance from "../config/axiosConfig";
import { clearSession, saveSession } from "../utils/session";

export const register = async (userData) => {
  try {
    const response = await axiosInstance.post("/users", userData);
    return response.data;
  } catch (error) {
    throw error.response?.data || { description: "No se pudo crear la cuenta." };
  }
};

export const login = async (identifier, password) => {
  try {
    const response = await axiosInstance.post("/auth/login", {
      identifier,
      password,
    });

    const { token, user } = response.data;

    saveSession(token, user);

    return response.data;
  } catch (error) {
    throw error.response?.data || { message: "Error de autenticación" };
  }
};

export const getCurrentUser = async () => {
  try {
    const response = await axiosInstance.get("/users/me");
    return response.data;
  } catch (error) {
    throw error.response?.data || { message: "No se pudo obtener el usuario" };
  }
};

export const logout = () => {
  clearSession();
};

const apiError = (error, fallback) => error.response?.data || { description: fallback };

/** Actualiza solo los campos enviados. */
export const updateProfile = async (changes) => {
  try {
    const response = await axiosInstance.put("/users/me", changes);
    return response.data;
  } catch (error) {
    throw apiError(error, "No se pudieron guardar tus datos.");
  }
};

export const changePassword = async (currentPassword, newPassword) => {
  try {
    await axiosInstance.put(
      "/users/me/password",
      { lastPassword: currentPassword, newPassword },
      { skipSessionExpiry: true }
    );
  } catch (error) {
    throw apiError(error, "No se pudo cambiar la contraseña.");
  }
};

export const deleteAccount = async (password) => {
  try {
    await axiosInstance.delete("/users/me", { data: { password }, skipSessionExpiry: true });
  } catch (error) {
    throw apiError(error, "No se pudo eliminar la cuenta.");
  }
};
