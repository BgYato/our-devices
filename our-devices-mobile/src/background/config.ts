import * as SecureStore from "expo-secure-store";

export const LOCATION_TASK = "ourdevices.background-location";
export const KEEPALIVE_TASK = "ourdevices.background-keepalive";

const CONFIG_KEY = "ourdevices.background-config";

/**
 * Lo que necesitan las tareas en segundo plano, guardado en un solo registro. Se lee con el
 * teléfono bloqueado, así que usa AFTER_FIRST_UNLOCK (con el valor por defecto, iOS lo niega).
 */
export type BackgroundConfig = {
  userId: string;
  deviceId: string;
  /** Credencial del dispositivo: no vence a las 24 h como la sesión del usuario. */
  deviceToken: string;
  mode: "saver" | "location";
  shareLocation: boolean;
};

const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

export async function readBackgroundConfig(): Promise<BackgroundConfig | null> {
  const raw = await SecureStore.getItemAsync(CONFIG_KEY, STORE_OPTIONS);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<BackgroundConfig>;
    if (
      typeof value.userId !== "string" ||
      typeof value.deviceId !== "string" ||
      typeof value.deviceToken !== "string" ||
      (value.mode !== "saver" && value.mode !== "location")
    ) {
      return null;
    }
    return {
      userId: value.userId,
      deviceId: value.deviceId,
      deviceToken: value.deviceToken,
      mode: value.mode,
      shareLocation: value.shareLocation === true,
    };
  } catch {
    return null;
  }
}

export async function writeBackgroundConfig(config: BackgroundConfig): Promise<void> {
  await SecureStore.setItemAsync(CONFIG_KEY, JSON.stringify(config), STORE_OPTIONS);
}

export async function clearBackgroundConfig(): Promise<void> {
  await SecureStore.deleteItemAsync(CONFIG_KEY, STORE_OPTIONS);
}
