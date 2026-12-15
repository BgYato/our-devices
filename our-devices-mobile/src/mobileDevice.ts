import * as Battery from "expo-battery";
import * as Device from "expo-device";
import * as FileSystem from "expo-file-system";
import * as Location from "expo-location";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { ApiError, apiRequest } from "./api";
import { getCellularInfo, getDeviceMetrics, isDeviceMetricsAvailable } from "../modules/device-metrics";
import { PrivacyPreferences } from "./preferences";
import { DeviceRecord, User } from "./types";

const DEVICE_KEY_PREFIX = "ourdevices.registered-device.";
const BYTES_PER_MB = 1024 * 1024;

type Coordinates = {
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
};

const NO_COORDINATES: Coordinates = { latitude: null, longitude: null, accuracyMeters: null };

function getPhoneInfo() {
  const model =
    [Device.manufacturer, Device.modelName].filter(Boolean).join(" ") ||
    Device.deviceName ||
    "Teléfono";
  return {
    name: Device.deviceName || model,
    model,
    osName: Device.osName || Platform.OS,
    osVersion: Device.osVersion || "Desconocida",
  };
}

async function getBattery(): Promise<{
  batteryLevel: number | null;
  batteryCharging: boolean | null;
}> {
  try {
    const [level, state] = await Promise.all([
      Battery.getBatteryLevelAsync(),
      Battery.getBatteryStateAsync(),
    ]);
    return {
      batteryLevel: level < 0 ? null : Math.round(level * 100),
      batteryCharging:
        state === Battery.BatteryState.UNKNOWN
          ? null
          : state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
    };
  } catch {
    return { batteryLevel: null, batteryCharging: null };
  }
}

async function getNetworkType(): Promise<string | null> {
  try {
    const network = await Network.getNetworkStateAsync();
    return network.type ?? null;
  } catch (error) {
    console.warn("No se pudo consultar el tipo de red:", error);
    return null;
  }
}

/** Tipo de red y, con datos móviles, generación (4G/5G), operador e intensidad de señal (0-4). */
async function getNetwork() {
  const networkType = await getNetworkType();
  const cellular =
    networkType === Network.NetworkStateType.CELLULAR
      ? await getCellularInfo()
      : { operator: null, generation: null, signalLevel: null };
  return {
    networkType,
    cellularGeneration: cellular.generation,
    cellularOperator: cellular.operator,
    cellularSignalLevel: cellular.signalLevel,
  };
}

function getStorageCapacity(): {
  freeStorageMB: number | null;
  totalStorageMB: number | null;
} {
  const freeBytes = FileSystem.Paths.availableDiskSpace;
  const totalBytes = FileSystem.Paths.totalDiskSpace;
  return {
    freeStorageMB:
      Number.isFinite(freeBytes) && freeBytes >= 0 ? Math.floor(freeBytes / BYTES_PER_MB) : null,
    totalStorageMB:
      Number.isFinite(totalBytes) && totalBytes >= 0 ? Math.floor(totalBytes / BYTES_PER_MB) : null,
  };
}

function toCoordinates(position: Location.LocationObject | null | undefined): Coordinates {
  if (!position) return NO_COORDINATES;
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracyMeters: position.coords.accuracy,
  };
}

/** Devuelve el id de este teléfono en el servidor, registrándolo la primera vez. */
export async function ensureMobileDevice(token: string, user: User): Promise<string> {
  const storageKey = `${DEVICE_KEY_PREFIX}${user.id}`;
  const savedDeviceId = await SecureStore.getItemAsync(storageKey);

  if (savedDeviceId) {
    try {
      await apiRequest<DeviceRecord>(`/devices/${savedDeviceId}`, { token });
      return savedDeviceId;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      await SecureStore.deleteItemAsync(storageKey);
    }
  }

  const info = getPhoneInfo();
  const devices = await apiRequest<DeviceRecord[]>("/devices/me", { token });
  const existingDevice = devices.find(
    (device) =>
      device.deviceTypeName === "Móvil" &&
      device.name === info.name &&
      device.osName === info.osName,
  );
  if (existingDevice) {
    await SecureStore.setItemAsync(storageKey, existingDevice.id);
    return existingDevice.id;
  }

  const registeredDevice = await apiRequest<DeviceRecord>("/devices", {
    method: "POST",
    token,
    body: {
      deviceTypeName: "Móvil",
      name: info.name,
      customName: info.name,
      hostname: info.model,
      osName: info.osName,
      osVersion: info.osVersion,
    },
  });
  await SecureStore.setItemAsync(storageKey, registeredDevice.id);
  return registeredDevice.id;
}

/**
 * Reporte completo con la app abierta. Si las preferencias no se pudieron leer (null), no se
 * envían las opciones de privacidad: el servidor conserva lo que tenía en vez de borrarlo.
 * Devuelve el error de ubicación, si lo hubo, para mostrarlo.
 */
export async function sendForegroundHeartbeat(
  token: string,
  deviceId: string,
  preferences: PrivacyPreferences | null,
): Promise<string | null> {
  const locationSharing = preferences?.locationSharing ?? null;
  const canShareWifiSsid =
    preferences === null ? null : preferences.wifiSsidSharing && isDeviceMetricsAvailable;
  let location = NO_COORDINATES;
  let locationError: string | null = null;

  if (locationSharing) {
    try {
      location = toCoordinates(
        await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      );
    } catch (error) {
      locationError =
        error instanceof Error
          ? `No se pudo obtener la ubicación: ${error.message}`
          : "No se pudo obtener la ubicación. Revisa que el servicio de ubicación esté activo.";
    }
  }

  let systemMetrics = {
    wifiSsid: null as string | null,
    audioVolumePercent: null as number | null,
    audioMuted: null as boolean | null,
  };
  try {
    systemMetrics = await getDeviceMetrics(Boolean(canShareWifiSsid));
  } catch (error) {
    console.warn("No se pudieron consultar las métricas nativas del dispositivo:", error);
  }

  const storage = getStorageCapacity();
  await apiRequest(`/devices/${deviceId}/heartbeat`, {
    method: "POST",
    token,
    body: {
      ...(await getBattery()),
      cpuUsagePercent: null,
      memoryUsagePercent: null,
      freeStorageMB: storage.freeStorageMB,
      totalStorageMB: storage.totalStorageMB,
      totalMemoryMB:
        Device.totalMemory != null ? Math.floor(Device.totalMemory / BYTES_PER_MB) : null,
      ...(await getNetwork()),
      wifiSsid: systemMetrics.wifiSsid,
      wifiSsidSharingEnabled: canShareWifiSsid,
      audioVolumePercent: systemMetrics.audioVolumePercent,
      audioMuted: systemMetrics.audioMuted,
      latitude: location.latitude,
      longitude: location.longitude,
      locationAccuracyMeters: location.accuracyMeters,
      locationSharingEnabled: locationSharing,
      background: false,
    },
  });
  return locationError;
}

/**
 * Reporte ligero desde segundo plano: solo batería, tipo de red y, si se comparte, ubicación.
 * El servidor conserva el resto de métricas del último reporte completo.
 */
export async function sendBackgroundHeartbeat(
  deviceToken: string,
  deviceId: string,
  shareLocation: boolean,
  position: Location.LocationObject | null,
): Promise<void> {
  const location = shareLocation ? toCoordinates(position) : NO_COORDINATES;
  await apiRequest(`/devices/${deviceId}/heartbeat`, {
    method: "POST",
    deviceToken,
    body: {
      ...(await getBattery()),
      ...(await getNetwork()),
      latitude: location.latitude,
      longitude: location.longitude,
      locationAccuracyMeters: location.accuracyMeters,
      locationSharingEnabled: shareLocation,
      background: true,
    },
  });
}
