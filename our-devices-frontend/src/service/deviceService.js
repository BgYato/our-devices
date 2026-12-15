import axiosInstance from "../config/axiosConfig";

export const getDevices = async () => {
  try {
    const response = await axiosInstance.get("/devices/me");
    return response.data;
  } catch (error) {
    console.error("Error obteniendo devices:", error);
    throw error;
  }
};

export const updateDevice = async (deviceId, deviceData) => {
  try {
    const response = await axiosInstance.put("/devices", deviceData, {
      params: { id: deviceId },
    });
    return response.data;
  } catch (error) {
    console.error("Error actualizando dispositivo:", error);
    throw error;
  }
};

export const deleteDevice = async (deviceId) => {
  try {
    await axiosInstance.delete("/devices", { params: { id: deviceId } });
  } catch (error) {
    console.error("Error eliminando dispositivo:", error);
    throw error;
  }
};

export const getDeviceSpecs = async (deviceId) => {
  try {
    const response = await axiosInstance.get(`/device-specs/${deviceId}`);
    return response.data;
  } catch (error) {
    console.error("Error obteniendo especificaciones:", error);
    throw error;
  }
};

/** Métricas (una muestra cada 5 min) y sesiones de conexión de las últimas `hours` horas. */
export const getDeviceHistory = async (deviceId, hours) => {
  try {
    const response = await axiosInstance.get(`/devices/${deviceId}/history`, {
      params: { hours },
    });
    return response.data;
  } catch (error) {
    console.error("Error obteniendo el historial:", error);
    throw error;
  }
};

/** Recorrido del dispositivo entre from y to (ISO): { from, to, retentionDays, points }. */
export const getDeviceRoute = async (deviceId, { from, to }) => {
  try {
    const response = await axiosInstance.get(`/devices/${deviceId}/route`, { params: { from, to } });
    return response.data;
  } catch (error) {
    console.error("Error obteniendo el recorrido:", error);
    throw error;
  }
};

/** Borra todo el recorrido guardado del dispositivo. */
export const deleteDeviceRoute = async (deviceId) => {
  try {
    await axiosInstance.delete(`/devices/${deviceId}/route`);
  } catch (error) {
    console.error("Error borrando el recorrido:", error);
    throw error;
  }
};

/**
 * Enlace al escritorio remoto del equipo en MeshCentral: { url, needsLogin, description }.
 * needsLogin = su cuenta de MeshCentral aún no existe (se crea al entrar una vez con Cuenta bgyato).
 */
export const getRemoteSession = async (deviceId) => {
  const response = await axiosInstance.get(`/devices/${encodeURIComponent(deviceId)}/remote`);
  return response.data;
};
