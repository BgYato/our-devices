import { requireOptionalNativeModule } from "expo-modules-core";

type DeviceMetricsModule = {
  getDeviceMetricsAsync: (includeWifiSsid: boolean) => Promise<{
    wifiSsid: string | null;
    audioVolumePercent: number | null;
    audioMuted: boolean | null;
  }>;
  getCellularInfoAsync?: () => Promise<CellularInfo>;
};

/** Datos móviles: operador, generación (2G-5G) e intensidad de señal (0-4); null si no se sabe. */
export type CellularInfo = {
  operator: string | null;
  generation: "2G" | "3G" | "4G" | "5G" | null;
  signalLevel: number | null;
};

const NO_CELLULAR: CellularInfo = { operator: null, generation: null, signalLevel: null };
const GENERATIONS = ["2G", "3G", "4G", "5G"] as const;

const nativeModule =
  requireOptionalNativeModule<DeviceMetricsModule>("DeviceMetrics");

export const isDeviceMetricsAvailable = nativeModule !== null;

export async function getDeviceMetrics(includeWifiSsid: boolean) {
  if (!nativeModule) {
    return {
      wifiSsid: null,
      audioVolumePercent: null,
      audioMuted: null,
    };
  }
  const metrics = await nativeModule.getDeviceMetricsAsync(includeWifiSsid);
  return {
    wifiSsid: metrics.wifiSsid || null,
    audioVolumePercent: metrics.audioVolumePercent,
    audioMuted: metrics.audioMuted,
  };
}

/** Nunca falla: sin el módulo (Expo Go, build anterior) o ante un error devuelve todo en null. */
export async function getCellularInfo(): Promise<CellularInfo> {
  if (!nativeModule?.getCellularInfoAsync) return NO_CELLULAR;
  try {
    const info = await nativeModule.getCellularInfoAsync();
    const operator = typeof info.operator === "string" ? info.operator.trim().slice(0, 64) : "";
    const level = info.signalLevel;
    return {
      operator: operator || null,
      generation: GENERATIONS.find((value) => value === info.generation) ?? null,
      signalLevel: Number.isInteger(level) && level! >= 0 && level! <= 4 ? level : null,
    };
  } catch {
    return NO_CELLULAR;
  }
}
