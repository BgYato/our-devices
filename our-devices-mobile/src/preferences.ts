import * as SecureStore from "expo-secure-store";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

/**
 * - off: solo reporta con la app abierta; al minimizarla avisa que se desconectó.
 * - saver: el sistema despierta la app cada 15 min o más para enviar batería y red.
 * - location: además reporta la ubicación cuando el teléfono se mueve (notificación fija en Android).
 */
export type BackgroundMode = "off" | "saver" | "location";

export type PrivacyPreferences = {
  locationSharing: boolean;
  wifiSsidSharing: boolean;
  backgroundMode: BackgroundMode;
};

const KEYS = {
  locationSharing: "ourdevices.location-sharing.",
  wifiSsidSharing: "ourdevices.wifi-ssid-sharing.",
  backgroundMode: "ourdevices.background-mode.",
} as const;

const BACKGROUND_MODES: readonly BackgroundMode[] = ["off", "saver", "location"];

export async function readPreferences(userId: string): Promise<PrivacyPreferences> {
  const [location, wifi, mode] = await Promise.all([
    SecureStore.getItemAsync(`${KEYS.locationSharing}${userId}`),
    SecureStore.getItemAsync(`${KEYS.wifiSsidSharing}${userId}`),
    SecureStore.getItemAsync(`${KEYS.backgroundMode}${userId}`),
  ]);
  return {
    locationSharing: location === "true",
    wifiSsidSharing: wifi === "true",
    backgroundMode: BACKGROUND_MODES.includes(mode as BackgroundMode)
      ? (mode as BackgroundMode)
      : "off",
  };
}

export async function writePreferences(
  userId: string,
  changes: Partial<PrivacyPreferences>,
): Promise<void> {
  await Promise.all(
    (Object.keys(changes) as (keyof PrivacyPreferences)[]).map((key) =>
      SecureStore.setItemAsync(`${KEYS[key]}${userId}`, String(changes[key])),
    ),
  );
}

export type PreferencesState =
  | { status: "loading"; preferences: null; error: "" }
  | { status: "ready"; preferences: PrivacyPreferences; error: "" }
  /** No se pudieron leer: no se debe asumir "desactivado" y borrar datos en el servidor. */
  | { status: "error"; preferences: null; error: string };

/** Lee las preferencias de privacidad del usuario cada vez que la pantalla gana el foco. */
export function usePrivacyPreferences(userId: string | undefined) {
  const [state, setState] = useState<PreferencesState>({
    status: "loading",
    preferences: null,
    error: "",
  });

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let active = true;
      setState({ status: "loading", preferences: null, error: "" });
      readPreferences(userId)
        .then((preferences) => {
          if (active) setState({ status: "ready", preferences, error: "" });
        })
        .catch((error: unknown) => {
          if (!active) return;
          setState({
            status: "error",
            preferences: null,
            error:
              error instanceof Error
                ? `No se pudieron leer las preferencias de privacidad: ${error.message}`
                : "No se pudieron leer las preferencias de privacidad.",
          });
        });
      return () => {
        active = false;
      };
    }, [userId]),
  );

  const update = useCallback(
    async (changes: Partial<PrivacyPreferences>) => {
      if (!userId) return;
      await writePreferences(userId, changes);
      setState((current) =>
        current.status === "ready"
          ? { ...current, preferences: { ...current.preferences, ...changes } }
          : current,
      );
    },
    [userId],
  );

  return { ...state, update };
}
