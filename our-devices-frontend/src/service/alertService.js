import axiosInstance from "../config/axiosConfig";

const fail = (error, fallback) => {
  throw error.response?.data || { description: fallback };
};

export const getAlertSettings = async () => {
  try {
    return (await axiosInstance.get("/alerts/settings")).data;
  } catch (error) {
    return fail(error, "No se pudieron cargar las alertas.");
  }
};

export const saveAlertSettings = async (settings) => {
  try {
    return (await axiosInstance.put("/alerts/settings", settings)).data;
  } catch (error) {
    return fail(error, "No se pudieron guardar las alertas.");
  }
};

export const setDeviceAlertsMuted = async (deviceId, muted) => {
  try {
    await axiosInstance.put(`/alerts/devices/${encodeURIComponent(deviceId)}`, { muted });
  } catch (error) {
    fail(error, "No se pudo cambiar el dispositivo.");
  }
};

export const sendTestAlert = async () => {
  try {
    return (await axiosInstance.post("/alerts/test")).data;
  } catch (error) {
    return fail(error, "No se pudo enviar la prueba.");
  }
};
