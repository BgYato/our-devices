/**
 * Tareas en segundo plano. TaskManager exige definirlas en el ámbito del módulo: cuando el
 * sistema despierta la app no hay ningún componente montado. Se importa desde app/_layout.tsx.
 */
import * as BackgroundTask from "expo-background-task";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState } from "react-native";
import { ApiError } from "../api";
import { sendBackgroundHeartbeat } from "../mobileDevice";
import {
  clearBackgroundConfig,
  KEEPALIVE_TASK,
  LOCATION_TASK,
  readBackgroundConfig,
} from "./config";
import { stopBackgroundWork } from "./control";

/** Evita reportes seguidos cuando coinciden la tarea periódica y un cambio de ubicación. */
const MIN_REPORT_GAP_MS = 2 * 60_000;
/** Una ubicación guardada más vieja que esto no se reporta como actual. */
const MAX_LAST_KNOWN_AGE_MS = 15 * 60_000;

let lastReportAt = 0;

async function report(position: Location.LocationObject | null): Promise<boolean> {
  // Con la app abierta ya reporta el panel cada 30 s (y iOS también entrega ubicaciones así).
  if (AppState.currentState === "active") return true;
  if (Date.now() - lastReportAt < MIN_REPORT_GAP_MS) return true;

  const config = await readBackgroundConfig();
  if (!config) {
    await stopBackgroundWork();
    return false;
  }
  try {
    await sendBackgroundHeartbeat(config.deviceToken, config.deviceId, config.shareLocation, position);
    lastReportAt = Date.now();
    return true;
  } catch (error) {
    // 401: credencial revocada; 403/404: el dispositivo se eliminó. No tiene sentido reintentar.
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
      const current = await readBackgroundConfig();
      if (current?.deviceToken === config.deviceToken) {
        await stopBackgroundWork();
        await clearBackgroundConfig();
      }
    } else {
      console.warn("No se pudo enviar el reporte en segundo plano:", error);
    }
    return false;
  }
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(
  LOCATION_TASK,
  async ({ data, error }) => {
    if (error) {
      console.warn("Error en la ubicación en segundo plano:", error.message);
      return;
    }
    const locations = data?.locations ?? [];
    await report(locations.at(-1) ?? null);
  },
);

TaskManager.defineTask(KEEPALIVE_TASK, async () => {
  let position: Location.LocationObject | null = null;
  try {
    // Solo la última ubicación conocida: no enciende el GPS. Sin permiso de segundo plano falla
    // y se reporta sin coordenadas (el servidor conserva las anteriores).
    position = await Location.getLastKnownPositionAsync({ maxAge: MAX_LAST_KNOWN_AGE_MS });
  } catch {
    position = null;
  }
  const ok = await report(position);
  return ok ? BackgroundTask.BackgroundTaskResult.Success : BackgroundTask.BackgroundTaskResult.Failed;
});
