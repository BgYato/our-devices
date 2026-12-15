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
/**
 * Con el modo ubicación, el sistema entrega una posición cada pocos minutos aunque el teléfono esté
 * quieto (control.ts). Se reporta si se movió esta distancia o si pasó este tiempo desde el último reporte.
 */
const REPORT_DISTANCE_METERS = 200;
const PERIODIC_REPORT_MS = 14 * 60_000;
/** Tiempo máximo para conseguir una ubicación nueva en la tarea periódica. */
const FRESH_POSITION_TIMEOUT_MS = 20_000;

let lastReportAt = 0;
let lastReportedPosition: Location.LocationObject | null = null;

/** Distancia en metros entre dos posiciones (haversine). */
function distanceMeters(a: Location.LocationObject, b: Location.LocationObject): number {
  const rad = (value: number) => (value * Math.PI) / 180;
  const dLat = rad(b.coords.latitude - a.coords.latitude);
  const dLon = rad(b.coords.longitude - a.coords.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.coords.latitude)) * Math.cos(rad(b.coords.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Si el teléfono no se movió y el último reporte es reciente, no hace falta otro. */
function isRedundant(position: Location.LocationObject): boolean {
  if (!lastReportedPosition) return false;
  if (Date.now() - lastReportAt >= PERIODIC_REPORT_MS) return false;
  return distanceMeters(lastReportedPosition, position) < REPORT_DISTANCE_METERS;
}

/** Una ubicación nueva (Wi-Fi/antenas), con tiempo límite: la tarea periódica tiene poco tiempo. */
async function freshPosition(): Promise<Location.LocationObject | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), FRESH_POSITION_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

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
    if (position) lastReportedPosition = position;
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
    const position = data?.locations?.at(-1) ?? null;
    if (position && isRedundant(position)) return;
    await report(position);
  },
);

TaskManager.defineTask(KEEPALIVE_TASK, async () => {
  let position: Location.LocationObject | null = null;
  try {
    // Primero la última ubicación conocida: no enciende nada. Sin permiso de segundo plano falla
    // y se reporta sin coordenadas (el servidor conserva las anteriores).
    position = await Location.getLastKnownPositionAsync({ maxAge: MAX_LAST_KNOWN_AGE_MS });
  } catch {
    position = null;
  }
  if (!position) {
    // Con el modo ubicación (y su permiso) se pide una nueva: si el teléfono está quieto, nadie más
    // la pide y la guardada caduca. En modo ahorro no se intenta: no hay permiso de segundo plano.
    const config = await readBackgroundConfig();
    if (config?.mode === "location" && config.shareLocation) {
      position = await freshPosition();
    }
  }
  const ok = await report(position);
  return ok ? BackgroundTask.BackgroundTaskResult.Success : BackgroundTask.BackgroundTaskResult.Failed;
});
