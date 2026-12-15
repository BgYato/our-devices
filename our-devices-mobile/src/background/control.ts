import * as BackgroundTask from "expo-background-task";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { apiRequest } from "../api";
import { BackgroundMode } from "../preferences";
import {
  BackgroundConfig,
  clearBackgroundConfig,
  KEEPALIVE_TASK,
  LOCATION_TASK,
  readBackgroundConfig,
  writeBackgroundConfig,
} from "./config";

/** Android: cada 15 min es el mínimo; el sistema puede retrasarlo (Doze, batería baja). */
const KEEPALIVE_INTERVAL_MINUTES = 15;
/**
 * Android: sin filtro de distancia, para que llegue una posición cada LOCATION_INTERVAL_MS aunque el
 * teléfono esté quieto; tasks.ts decide si reportarla (si se movió 200 m o cada 15 min). Así el modo
 * ubicación no depende de la tarea periódica, que el sistema puede retrasar o cancelar.
 * iOS entrega ubicaciones continuas en segundo plano: ahí sí se filtra por distancia.
 */
const LOCATION_DISTANCE_METERS = Platform.OS === "android" ? 0 : 200;
const LOCATION_INTERVAL_MS = 5 * 60_000;

export async function stopBackgroundWork(): Promise<void> {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    }
  } catch (error) {
    console.warn("No se pudo detener la ubicación en segundo plano:", error);
  }
  try {
    if (await TaskManager.isTaskRegisteredAsync(KEEPALIVE_TASK)) {
      await BackgroundTask.unregisterTaskAsync(KEEPALIVE_TASK);
    }
  } catch (error) {
    console.warn("No se pudo cancelar la tarea en segundo plano:", error);
  }
}

async function getDeviceToken(token: string, userId: string, deviceId: string): Promise<string> {
  const existing = await readBackgroundConfig();
  if (existing && existing.userId === userId && existing.deviceId === deviceId) {
    return existing.deviceToken;
  }
  const response = await apiRequest<{ token: string }>(`/devices/${deviceId}/agent-token`, {
    method: "POST",
    token,
  });
  return response.token;
}

async function startLocationUpdates(): Promise<void> {
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    // Precisión media (Wi-Fi/antenas): mucho menos consumo que el GPS.
    accuracy: Location.Accuracy.Balanced,
    distanceInterval: LOCATION_DISTANCE_METERS,
    timeInterval: LOCATION_INTERVAL_MS,
    deferredUpdatesDistance: LOCATION_DISTANCE_METERS,
    deferredUpdatesInterval: LOCATION_INTERVAL_MS,
    // En iOS, una pausa automática no se reanuda hasta abrir la app.
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.Other,
    showsBackgroundLocationIndicator: false,
    foregroundService: {
      notificationTitle: "OurDevices activo",
      notificationBody: "Compartiendo el estado y la ubicación de este teléfono con tu cuenta.",
      notificationColor: "#60a5fa",
      killServiceOnDestroy: false,
    },
  });
}

/**
 * Deja el segundo plano como pide el modo. Es idempotente: se puede llamar en cada inicio para
 * reanudar las tareas (por ejemplo, tras volver a conceder un permiso).
 */
export async function applyBackgroundMode(options: {
  token: string;
  userId: string;
  deviceId: string;
  mode: BackgroundMode;
  shareLocation: boolean;
}): Promise<void> {
  const { token, userId, deviceId, mode, shareLocation } = options;
  if (mode === "off") {
    await disableBackgroundReporting(token);
    return;
  }

  if ((await BackgroundTask.getStatusAsync()) === BackgroundTask.BackgroundTaskStatus.Restricted) {
    throw new Error(
      "El sistema tiene restringidas las tareas en segundo plano para esta app. Revisa el ahorro de batería en los ajustes del teléfono.",
    );
  }
  if (mode === "location") {
    const permission = await Location.getBackgroundPermissionsAsync();
    if (permission.status !== "granted") {
      throw new Error(
        "Falta el permiso de ubicación «Permitir todo el tiempo». Concédelo en los ajustes del teléfono.",
      );
    }
  }

  const config: BackgroundConfig = {
    userId,
    deviceId,
    deviceToken: await getDeviceToken(token, userId, deviceId),
    mode,
    shareLocation,
  };
  await writeBackgroundConfig(config);

  if (!(await TaskManager.isTaskRegisteredAsync(KEEPALIVE_TASK))) {
    await BackgroundTask.registerTaskAsync(KEEPALIVE_TASK, {
      minimumInterval: KEEPALIVE_INTERVAL_MINUTES,
    });
  }
  if (mode === "location") {
    await startLocationUpdates();
  } else if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
}

/**
 * Detiene las tareas y borra la credencial del dispositivo. Con la sesión del usuario, también
 * la revoca en el servidor (si falla, el servidor la invalida al emitir una nueva).
 */
export async function disableBackgroundReporting(userToken?: string | null): Promise<void> {
  await stopBackgroundWork();
  const config = await readBackgroundConfig().catch(() => null);
  if (config && userToken) {
    try {
      await apiRequest(`/devices/${config.deviceId}/agent-token`, {
        method: "DELETE",
        token: userToken,
      });
    } catch (error) {
      console.warn("No se pudo revocar la credencial del teléfono:", error);
    }
  }
  await clearBackgroundConfig();
}
