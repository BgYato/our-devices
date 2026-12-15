import * as Location from "expo-location";
import { Redirect, router } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { isDeviceMetricsAvailable } from "../../modules/device-metrics";
import { applyBackgroundMode } from "../background/control";
import { ensureMobileDevice } from "../mobileDevice";
import { BackgroundMode, usePrivacyPreferences } from "../preferences";
import { useSession } from "../session";

const colors = {
  background: "#080e1a",
  surface: "#111b2b",
  surfaceRaised: "#172438",
  border: "#26364d",
  text: "#f1f5f9",
  secondary: "#a7b5c8",
  muted: "#74839a",
  blue: "#60a5fa",
  green: "#34d399",
  red: "#fca5a5",
};

const BACKGROUND_OPTIONS: {
  mode: BackgroundMode;
  title: string;
  description: string;
  cost: string;
}[] = [
  {
    mode: "off",
    title: "Solo con la app abierta",
    description: "Reporta cada 30 s mientras usas OurDevices. Al minimizarla, aparece desconectado.",
    cost: "Sin consumo en segundo plano",
  },
  {
    mode: "saver",
    title: "Ahorro",
    description:
      "El sistema despierta la app cada 15 minutos o más para enviar batería y tipo de red. Aparece como «Segundo plano». La ubicación queda como la última vista con la app abierta.",
    cost: "Consumo muy bajo · sin notificación",
  },
  {
    mode: "location",
    title: "Ubicación en segundo plano",
    description:
      "Además del modo ahorro, envía la ubicación aproximada cada 15 minutos y cuando el teléfono se mueve unos 200 m. Requiere «Compartir ubicación» y el permiso «Permitir todo el tiempo».",
    cost:
      Platform.OS === "android"
        ? "Consumo bajo o medio · notificación fija"
        : "Consumo bajo o medio",
  },
];

/**
 * Abre la lista de optimización de batería de Android (allí se elige «Sin restricciones» para la app).
 * Si el teléfono no tiene esa pantalla, abre los ajustes de la app.
 */
async function openBatterySettings() {
  try {
    await Linking.sendIntent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS");
  } catch {
    await Linking.openSettings();
  }
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? `${fallback}: ${error.message}` : `${fallback}.`;
}

function PrivacyOption({
  title,
  description,
  enabled,
  disabled,
  unavailable,
  message,
  onToggle,
}: {
  title: string;
  description: string;
  enabled: boolean;
  disabled: boolean;
  unavailable?: boolean;
  message: string;
  onToggle: () => void;
}) {
  return (
    <View style={styles.optionCard}>
      <View style={styles.optionCopy}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionDescription}>{description}</Text>
        {message ? <Text style={styles.message}>{message}</Text> : null}
      </View>
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: enabled, disabled }}
        disabled={disabled}
        onPress={onToggle}
        style={[
          styles.toggle,
          enabled && styles.toggleEnabled,
          disabled && styles.toggleDisabled,
        ]}
      >
        <Text style={styles.toggleText}>
          {unavailable ? "No disponible" : enabled ? "Activada" : "Desactivada"}
        </Text>
      </Pressable>
    </View>
  );
}

/** Explica el permiso antes de pedirlo: en Android 11+ el sistema abre la pantalla de ajustes. */
function confirmBackgroundPermission(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      "Ubicación todo el tiempo",
      Platform.OS === "android"
        ? "Para reportar la ubicación con la app cerrada, en la siguiente pantalla elige «Permitir todo el tiempo»."
        : "Para reportar la ubicación con la app cerrada, iOS te pedirá permitir el acceso «Siempre».",
      [
        { text: "Cancelar", style: "cancel", onPress: () => resolve(false) },
        { text: "Continuar", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export default function SettingsRoute() {
  const { token, user, loading } = useSession();
  const { status, preferences, error: preferencesError, update } = usePrivacyPreferences(user?.id);
  const [busy, setBusy] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const [wifiSsidMessage, setWifiSsidMessage] = useState("");
  const [backgroundMessage, setBackgroundMessage] = useState("");
  const [showOpenSettings, setShowOpenSettings] = useState(false);

  /** Aplica el modo en el teléfono y, solo si funcionó, lo guarda como preferencia. */
  const applyMode = useCallback(
    async (mode: BackgroundMode, shareLocation: boolean) => {
      if (!token || !user) return;
      const deviceId = await ensureMobileDevice(token, user);
      await applyBackgroundMode({ token, userId: user.id, deviceId, mode, shareLocation });
      await update({ backgroundMode: mode });
    },
    [token, user, update],
  );

  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  }, []);

  const toggleLocationSharing = useCallback(
    () =>
      run(async () => {
        if (!preferences) return;
        setBackgroundMessage("");
        if (preferences.locationSharing) {
          try {
            await update({ locationSharing: false });
            // Sin ubicación, el modo con ubicación ya no tiene sentido: pasa a ahorro.
            if (preferences.backgroundMode !== "off") {
              await applyMode(
                preferences.backgroundMode === "location" ? "saver" : preferences.backgroundMode,
                false,
              );
            }
            setLocationMessage(
              preferences.backgroundMode === "location"
                ? "Ubicación desactivada. El segundo plano pasó a modo ahorro."
                : "La ubicación dejará de compartirse y se eliminará del servidor al sincronizar.",
            );
          } catch (error) {
            setLocationMessage(errorText(error, "No se pudo guardar el cambio"));
          }
          return;
        }

        try {
          const permission = await Location.requestForegroundPermissionsAsync();
          if (permission.status !== "granted") {
            setLocationMessage(
              "No se activó. Concede permiso de ubicación mientras usas la app en los ajustes del teléfono.",
            );
            return;
          }
          await update({ locationSharing: true });
          if (preferences.backgroundMode !== "off") {
            await applyMode(preferences.backgroundMode, true);
          }
          setLocationMessage("Se compartirá mientras la app esté abierta.");
        } catch (error) {
          setLocationMessage(errorText(error, "No se pudo activar la ubicación"));
        }
      }),
    [preferences, update, applyMode, run],
  );

  const toggleWifiSsidSharing = useCallback(
    () =>
      run(async () => {
        if (!preferences) return;
        if (preferences.wifiSsidSharing) {
          try {
            await update({ wifiSsidSharing: false });
            setWifiSsidMessage("El nombre de red se borrará del servidor en la próxima sincronización.");
          } catch (error) {
            setWifiSsidMessage(errorText(error, "No se pudo guardar el cambio"));
          }
          return;
        }
        try {
          const permission = await Location.requestForegroundPermissionsAsync();
          if (permission.status !== "granted") {
            setWifiSsidMessage(
              "No se activó. El sistema requiere permiso de ubicación para consultar el SSID.",
            );
            return;
          }
          await update({ wifiSsidSharing: true });
          setWifiSsidMessage("Se comparte el nombre de red, nunca la contraseña.");
        } catch (error) {
          setWifiSsidMessage(errorText(error, "No se pudo activar el nombre de la red"));
        }
      }),
    [preferences, update, run],
  );

  const selectBackgroundMode = useCallback(
    (mode: BackgroundMode) =>
      run(async () => {
        if (!preferences || mode === preferences.backgroundMode) return;
        setShowOpenSettings(false);
        setBackgroundMessage("");
        try {
          if (mode === "location") {
            if (!preferences.locationSharing) {
              setBackgroundMessage("Activa primero «Compartir ubicación».");
              return;
            }
            const current = await Location.getBackgroundPermissionsAsync();
            if (current.status !== "granted") {
              if (!(await confirmBackgroundPermission())) return;
              const requested = await Location.requestBackgroundPermissionsAsync();
              if (requested.status !== "granted") {
                setBackgroundMessage(
                  "No se activó: falta el permiso «Permitir todo el tiempo». Puedes concederlo en los ajustes del teléfono.",
                );
                setShowOpenSettings(true);
                return;
              }
            }
          }
          await applyMode(mode, preferences.locationSharing);
          setBackgroundMessage(
            mode === "off"
              ? "El teléfono solo reportará con la app abierta."
              : "Listo. Si el teléfono tiene ahorro de batería estricto, puede retrasar los reportes.",
          );
        } catch (error) {
          setBackgroundMessage(errorText(error, "No se pudo cambiar el modo"));
        }
      }),
    [preferences, applyMode, run],
  );

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.blue} size="large" />
      </View>
    );
  }
  if (!token || !user) return <Redirect href="/login" />;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
            <Text style={styles.backText}>‹  Volver</Text>
          </Pressable>
          <Text style={styles.eyebrow}>PREFERENCIAS</Text>
          <Text style={styles.title}>Privacidad y permisos</Text>
          <Text style={styles.subtitle}>
            Tú decides qué información comparte este teléfono y cuándo.
          </Text>
        </View>

        {status === "loading" ? (
          <ActivityIndicator color={colors.blue} size="small" />
        ) : !preferences ? (
          <Text style={styles.error}>{preferencesError}</Text>
        ) : (
          <>
            <PrivacyOption
              title="Compartir ubicación"
              description="Envía la ubicación aproximada mientras OurDevices está abierto. Al desactivarla, la posición guardada se elimina al sincronizar."
              enabled={preferences.locationSharing}
              disabled={busy}
              message={locationMessage}
              onToggle={() => void toggleLocationSharing()}
            />
            <PrivacyOption
              title="Compartir nombre de red Wi-Fi"
              description={
                isDeviceMetricsAvailable
                  ? "Envía el SSID actual, nunca la contraseña. En Android debes activar esta opción, conceder permiso de ubicación y mantener encendido el servicio de ubicación del teléfono. Esto no comparte coordenadas."
                  : "Requiere un development build para incluir el módulo nativo. Expo Go no puede leer el SSID."
              }
              enabled={preferences.wifiSsidSharing}
              disabled={busy || !isDeviceMetricsAvailable}
              unavailable={!isDeviceMetricsAvailable}
              message={wifiSsidMessage}
              onToggle={() => void toggleWifiSsidSharing()}
            />

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Segundo plano</Text>
              <Text style={styles.sectionSubtitle}>
                Mantiene este teléfono visible en tu cuenta con la app cerrada.
              </Text>
            </View>
            {BACKGROUND_OPTIONS.map((option) => {
              const selected = preferences.backgroundMode === option.mode;
              const blocked = option.mode === "location" && !preferences.locationSharing;
              return (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled: busy }}
                  disabled={busy}
                  key={option.mode}
                  onPress={() => void selectBackgroundMode(option.mode)}
                  style={[
                    styles.modeCard,
                    selected && styles.modeCardSelected,
                    blocked && styles.modeCardBlocked,
                  ]}
                >
                  <View style={[styles.radio, selected && styles.radioSelected]}>
                    {selected ? <View style={styles.radioDot} /> : null}
                  </View>
                  <View style={styles.optionCopy}>
                    <Text style={styles.optionTitle}>{option.title}</Text>
                    <Text style={styles.optionDescription}>{option.description}</Text>
                    <Text style={styles.modeCost}>{option.cost}</Text>
                  </View>
                </Pressable>
              );
            })}
            {busy ? <ActivityIndicator color={colors.blue} size="small" /> : null}
            {backgroundMessage ? <Text style={styles.message}>{backgroundMessage}</Text> : null}
            {showOpenSettings ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void Linking.openSettings()}
                style={styles.settingsLink}
              >
                <Text style={styles.settingsLinkText}>Abrir ajustes del teléfono</Text>
              </Pressable>
            ) : null}
            {Platform.OS === "android" && preferences.backgroundMode !== "off" ? (
              <View style={styles.infoCard}>
                <Text style={styles.infoTitle}>Si deja de reportar al cerrar la app</Text>
                <Text style={styles.infoDescription}>
                  El ahorro de batería de Android puede detener OurDevices al quitarla de recientes. Busca
                  OurDevices en la lista y elige «Sin restricciones» o «No optimizar». En Xiaomi activa
                  también «Inicio automático»; en Samsung, quítala de «Aplicaciones en suspensión».
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void openBatterySettings()}
                  style={styles.settingsLink}
                >
                  <Text style={styles.settingsLinkText}>Abrir ajustes de batería</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        )}

        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>Métricas del dispositivo</Text>
          <Text style={styles.infoDescription}>
            El tipo de conexión y el volumen de audio se reportan automáticamente cuando el sistema
            los permite. En segundo plano solo se envían batería, tipo de red y ubicación (si la
            compartes). En Expo Go, el volumen, el SSID y el segundo plano no están disponibles.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 52,
    paddingBottom: 36,
    gap: 14,
  },
  header: { marginBottom: 8 },
  backButton: { alignSelf: "flex-start", marginBottom: 22 },
  backText: { color: colors.blue, fontSize: 14, fontWeight: "700" },
  eyebrow: { color: colors.blue, fontSize: 10, fontWeight: "800", letterSpacing: 1.8 },
  title: { marginTop: 7, color: colors.text, fontSize: 25, fontWeight: "800" },
  subtitle: { marginTop: 7, color: colors.secondary, fontSize: 13, lineHeight: 19 },
  optionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.surface,
  },
  optionCopy: { flex: 1 },
  optionTitle: { color: colors.text, fontSize: 14, fontWeight: "700" },
  optionDescription: { marginTop: 6, color: colors.secondary, fontSize: 12, lineHeight: 18 },
  message: { marginTop: 7, color: colors.blue, fontSize: 11, lineHeight: 16 },
  toggle: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.surfaceRaised,
  },
  toggleEnabled: { backgroundColor: "#064e3b" },
  toggleDisabled: { opacity: 0.5 },
  toggleText: { color: colors.text, fontSize: 10, fontWeight: "700" },
  sectionHeader: { marginTop: 14 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: "700" },
  sectionSubtitle: { marginTop: 4, color: colors.muted, fontSize: 12, lineHeight: 17 },
  modeCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.surface,
  },
  modeCardSelected: { borderColor: colors.blue, backgroundColor: colors.surfaceRaised },
  modeCardBlocked: { opacity: 0.6 },
  modeCost: { marginTop: 8, color: colors.green, fontSize: 11, fontWeight: "700" },
  radio: {
    width: 18,
    height: 18,
    marginTop: 1,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: colors.muted,
    borderRadius: 9,
  },
  radioSelected: { borderColor: colors.blue },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.blue },
  settingsLink: { alignSelf: "flex-start" },
  settingsLinkText: { color: colors.blue, fontSize: 13, fontWeight: "700" },
  error: { color: colors.red, fontSize: 13, lineHeight: 19 },
  infoCard: {
    marginTop: 4,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.surfaceRaised,
  },
  infoTitle: { color: colors.text, fontSize: 13, fontWeight: "700" },
  infoDescription: { marginTop: 6, color: colors.secondary, fontSize: 12, lineHeight: 18 },
});
