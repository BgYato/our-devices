import { Redirect, router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ApiError, apiRequest } from "../api";
import { readBackgroundConfig } from "../background/config";
import { applyBackgroundMode } from "../background/control";
import {
  ensureMobileDevice,
  sendBackgroundHeartbeat,
  sendForegroundHeartbeat,
} from "../mobileDevice";
import { usePrivacyPreferences } from "../preferences";
import { useSession } from "../session";
import { DeviceRecord } from "../types";

const SYNC_INTERVAL_MS = 30_000;

const colors = {
  background: "#080e1a",
  surface: "#111b2b",
  surfaceRaised: "#172438",
  border: "#26364d",
  text: "#f1f5f9",
  secondary: "#a7b5c8",
  muted: "#74839a",
  blue: "#60a5fa",
  cyan: "#22d3ee",
  purple: "#a78bfa",
  green: "#34d399",
  sky: "#38bdf8",
  red: "#fca5a5",
};

function getNetworkLabel(value: string | null | undefined): string {
  const labels: Record<string, string> = {
    WIFI: "Wi-Fi",
    CELLULAR: "Datos móviles",
    ETHERNET: "Ethernet",
    NONE: "Sin conexión",
    UNKNOWN: "Desconocida",
  };
  return value ? labels[value] || value : "Sin datos";
}

/** " · 4G · Claro · señal 3/4" con lo que se sepa de los datos móviles. */
function cellularDetail(telemetry: {
  cellularGeneration?: string | null;
  cellularOperator?: string | null;
  cellularSignalLevel?: number | null;
}): string {
  const parts = [
    telemetry.cellularGeneration,
    telemetry.cellularOperator,
    telemetry.cellularSignalLevel != null ? `señal ${telemetry.cellularSignalLevel}/4` : null,
  ].filter(Boolean);
  return parts.length ? ` · ${parts.join(" · ")}` : "";
}

type Presence = "online" | "background" | "offline";

function getPresence(device: DeviceRecord): Presence {
  const status = device.status?.toLowerCase();
  if (status === "online" || status === "background") return status;
  if (status) return "offline";
  return device.isOnline ? "online" : "offline";
}

const PRESENCE_LABELS: Record<Presence, string> = {
  online: "En línea",
  background: "Segundo plano",
  offline: "Desconectado",
};

function isActive(device: DeviceRecord) {
  return getPresence(device) !== "offline";
}

function Metric({
  label,
  value,
  color,
}: {
  label: string;
  value: number | null | undefined;
  color: string;
}) {
  const amount = Math.max(0, Math.min(100, value ?? 0));
  return (
    <View style={styles.metric}>
      <View style={styles.metricHeading}>
        <Text style={styles.metricLabel}>{label}</Text>
        <Text style={styles.metricValue}>{`${Math.round(amount)}%`}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${amount}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

function DeviceCard({ device }: { device: DeviceRecord }) {
  const [expanded, setExpanded] = useState(false);
  const presence = getPresence(device);
  const telemetry = device.telemetry;
  const battery = telemetry?.batteryLevel ?? device.batteryLevel;
  return (
    <View style={styles.deviceCard}>
      <View style={styles.deviceHeader}>
        <View style={styles.deviceTitleGroup}>
          <Text style={styles.deviceType}>{device.deviceTypeName || "Dispositivo"}</Text>
          <Text numberOfLines={1} style={styles.deviceName}>
            {device.customName || device.name || "Sin nombre"}
          </Text>
        </View>
        <View style={[styles.statusPill, styles[`${presence}Pill`]]}>
          <View style={[styles.statusDot, styles[`${presence}Dot`]]} />
          <Text style={[styles.statusText, styles[`${presence}Text`]]}>
            {PRESENCE_LABELS[presence]}
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        style={styles.detailsToggle}
      >
        <Text style={styles.detailsToggleText}>
          {expanded ? "Ocultar detalles" : "Ver detalles"}
        </Text>
        <Text style={styles.detailsToggleIcon}>{expanded ? "−" : "+"}</Text>
      </Pressable>
      {expanded ? (
        <View style={styles.expandedDetails}>
          {telemetry?.cpuUsagePercent != null || telemetry?.memoryUsagePercent != null ||
          battery != null || telemetry?.audioVolumePercent != null ? (
            <View style={styles.metrics}>
              {telemetry?.cpuUsagePercent != null ? (
                <Metric label="CPU" value={telemetry.cpuUsagePercent} color={colors.cyan} />
              ) : null}
              {telemetry?.memoryUsagePercent != null ? (
                <Metric label="Memoria" value={telemetry.memoryUsagePercent} color={colors.purple} />
              ) : null}
              {battery != null ? <Metric label="Batería" value={battery} color={colors.green} /> : null}
              {telemetry?.audioVolumePercent != null ? (
                <Metric label="Volumen de audio" value={telemetry.audioVolumePercent} color={colors.blue} />
              ) : null}
            </View>
          ) : null}
          {telemetry?.freeStorageMB != null ? (
            <Text style={styles.deviceData}>
              Almacenamiento libre: {(telemetry.freeStorageMB / 1024).toFixed(1)} GB
              {telemetry.totalStorageMB != null
                ? ` de ${(telemetry.totalStorageMB / 1024).toFixed(1)} GB`
                : ""}
            </Text>
          ) : null}
          {telemetry?.totalMemoryMB != null ? (
            <Text style={styles.deviceData}>
              Memoria RAM: {(telemetry.totalMemoryMB / 1024).toFixed(1)} GB
            </Text>
          ) : null}
          {telemetry?.networkType || telemetry?.wifiSsid ? (
            <Text style={styles.deviceData}>
              Red: {getNetworkLabel(telemetry.networkType)}
              {cellularDetail(telemetry)}
              {telemetry.wifiSsid
                ? ` · ${telemetry.wifiSsid}`
                : telemetry.wifiSsidSharingEnabled
                  ? " · nombre no disponible"
                  : ""}
            </Text>
          ) : null}
          {telemetry?.audioVolumePercent != null && telemetry.audioMuted ? (
            <Text style={styles.deviceData}>Salida de audio silenciada</Text>
          ) : null}
          {telemetry?.latitude != null && telemetry.longitude != null ? (
            <Text style={styles.deviceData}>
              Ubicación: {telemetry.latitude.toFixed(5)}, {telemetry.longitude.toFixed(5)}
              {telemetry.locationCapturedAt
                ? ` · ${new Date(telemetry.locationCapturedAt).toLocaleString()}`
                : ""}
            </Text>
          ) : null}
          {device.hostname || device.osName || device.osVersion ? (
            <Text style={styles.deviceData}>
              {[device.hostname, device.osName, device.osVersion].filter(Boolean).join(" ")}
            </Text>
          ) : null}
          <Text style={styles.lastSeen}>
            Última señal: {device.lastSeen ? new Date(device.lastSeen).toLocaleString() : "Sin registro"}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export default function DashboardRoute() {
  const { token, user, loading, signOut } = useSession();
  const preferencesState = usePrivacyPreferences(user?.id);
  const preferences = preferencesState.preferences;
  const preferencesSettled = preferencesState.status !== "loading";
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [locationMessage, setLocationMessage] = useState("");
  const [backgroundMessage, setBackgroundMessage] = useState("");
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const syncInProgress = useRef(false);
  const mobileDeviceId = useRef<string | null>(null);
  const backgroundChecked = useRef(false);

  const syncDevices = useCallback(async () => {
    if (!token || !user || !preferencesSettled || syncInProgress.current) return;
    syncInProgress.current = true;
    setRefreshing(true);
    try {
      const deviceId = await ensureMobileDevice(token, user);
      mobileDeviceId.current = deviceId;
      const locationError = await sendForegroundHeartbeat(token, deviceId, preferences);
      const latestDevices = await apiRequest<DeviceRecord[]>("/devices/me", { token });
      setDevices(latestDevices);
      setLastSync(new Date());
      setLocationMessage(locationError || "");
      setErrorMessage("");
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await signOut(true);
        router.replace("/login");
      } else {
        setErrorMessage(
          error instanceof Error ? error.message : "No se pudieron sincronizar los dispositivos.",
        );
      }
    } finally {
      syncInProgress.current = false;
      setRefreshing(false);
    }
  }, [token, user, signOut, preferencesSettled, preferences]);

  // Una vez por sesión: reanuda el segundo plano elegido (tras reiniciar, volver a iniciar
  // sesión o conceder de nuevo un permiso). Necesita el id del teléfono del primer sync.
  useEffect(() => {
    if (!token || !user || !preferences || !lastSync || backgroundChecked.current) return;
    const deviceId = mobileDeviceId.current;
    if (!deviceId) return;
    backgroundChecked.current = true;
    if (preferences.backgroundMode === "off") return;
    applyBackgroundMode({
      token,
      userId: user.id,
      deviceId,
      mode: preferences.backgroundMode,
      shareLocation: preferences.locationSharing,
    })
      .then(() => setBackgroundMessage(""))
      .catch((error: unknown) => {
        setBackgroundMessage(
          error instanceof Error
            ? `El reporte en segundo plano está en pausa: ${error.message}`
            : "El reporte en segundo plano está en pausa.",
        );
      });
  }, [token, user, preferences, lastSync]);

  /** Al minimizar: si hay segundo plano, se marca así; si no, se avisa la desconexión. */
  const reportLeavingForeground = useCallback(async () => {
    const deviceId = mobileDeviceId.current;
    if (!token || !deviceId) return;
    try {
      const config = await readBackgroundConfig();
      if (config && config.deviceId === deviceId) {
        await sendBackgroundHeartbeat(config.deviceToken, deviceId, config.shareLocation, null);
        return;
      }
      await apiRequest(`/devices/${deviceId}/disconnect`, { method: "POST", token });
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? `No se pudo actualizar el estado del teléfono al salir: ${error.message}`
          : "No se pudo actualizar el estado del teléfono al salir.",
      );
    }
  }, [token]);

  const disconnectMobileDevice = useCallback(async () => {
    if (!token || !mobileDeviceId.current) return;
    try {
      await apiRequest(`/devices/${mobileDeviceId.current}/disconnect`, {
        method: "POST",
        token,
      });
    } catch (error) {
      console.warn("No se pudo marcar el teléfono como desconectado:", error);
    }
  }, [token]);

  useEffect(() => {
    if (!token || !user || !preferencesSettled) return;
    let interval: ReturnType<typeof setInterval> | undefined;
    let currentAppState = AppState.currentState ?? "active";
    const syncIfActive = () => {
      if (currentAppState === "active") void syncDevices();
    };
    const beginForegroundSync = () => {
      if (interval) clearInterval(interval);
      syncIfActive();
      interval = setInterval(syncIfActive, SYNC_INTERVAL_MS);
    };
    beginForegroundSync();
    const subscription = AppState.addEventListener("change", (nextState) => {
      const previousAppState = currentAppState;
      currentAppState = nextState;
      if (nextState === "active") {
        beginForegroundSync();
      } else {
        if (interval) {
          clearInterval(interval);
          interval = undefined;
        }
        if (nextState === "background" && previousAppState === "active") {
          void reportLeavingForeground();
        }
      }
    });
    return () => {
      subscription.remove();
      if (interval) clearInterval(interval);
    };
  }, [token, user, syncDevices, preferencesSettled, reportLeavingForeground]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.blue} size="large" />
      </View>
    );
  }
  if (!token || !user) return <Redirect href="/login" />;

  const fullName = `${user.firstName} ${user.lastName}`.trim();
  const sortedDevices = [...devices].sort(
    (first, second) => Number(isActive(second)) - Number(isActive(first)),
  );
  const activeDeviceCount = devices.filter(isActive).length;
  const backgroundMode = preferences?.backgroundMode ?? "off";
  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.dashboardScroll}
        refreshControl={
          <RefreshControl
            onRefresh={() => void syncDevices()}
            refreshing={refreshing}
            tintColor={colors.blue}
          />
        }
      >
        <View style={styles.dashboardHeader}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>CENTRO DE CONTROL</Text>
            <Text style={styles.greeting}>Hola, {user.firstName || user.username}</Text>
            <Text style={styles.headerHint}>{fullName || user.email}</Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/settings")}
              style={styles.settingsButton}
            >
              <Text style={styles.settingsText}>Ajustes</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                void (async () => {
                  await disconnectMobileDevice();
                  await signOut();
                  router.replace("/login");
                })();
              }}
              style={styles.logoutButton}
            >
              <Text style={styles.logoutText}>Salir</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.syncStatusRow}>
          <View style={[styles.statusDot, refreshing ? styles.onlineDot : styles.offlineDot]} />
          <Text style={styles.syncStatusText}>
            {refreshing
              ? "Actualizando dispositivos…"
              : lastSync
                ? `Actualizado ${lastSync.toLocaleTimeString()}`
                : "Actualización automática cada 30 s"}
          </Text>
        </View>
        {locationMessage ? <Text style={styles.syncNotice}>{locationMessage}</Text> : null}
        {backgroundMessage ? <Text style={styles.syncNotice}>{backgroundMessage}</Text> : null}
        {preferencesState.error ? <Text style={styles.syncNotice}>{preferencesState.error}</Text> : null}

        {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}
        <View style={styles.listHeading}>
          <View>
            <Text style={styles.sectionTitle}>Tus dispositivos</Text>
            <Text style={styles.sectionSubtitle}>
              {activeDeviceCount} activos · {devices.length - activeDeviceCount} desconectados
            </Text>
          </View>
          <View style={styles.listActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/map")}
              style={styles.mapButton}
            >
              <Text style={styles.mapButtonText}>Mapa</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={refreshing}
              onPress={() => void syncDevices()}
              style={styles.refreshButton}
            >
              <Text style={styles.refreshText}>Actualizar</Text>
            </Pressable>
          </View>
        </View>
        {devices.length ? (
          sortedDevices.map((device) => <DeviceCard device={device} key={device.id} />)
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Aún no hay dispositivos</Text>
            <Text style={styles.emptyDescription}>
              Al sincronizar, este teléfono se registra automáticamente. Los equipos de escritorio
              aparecerán cuando inicien su agente.
            </Text>
            {refreshing ? <ActivityIndicator color={colors.blue} /> : null}
          </View>
        )}
        <Text style={styles.privacyNote}>
          {backgroundMode === "off"
            ? "Al minimizar la app, el teléfono aparece como desconectado. Puedes mantenerlo activo en segundo plano desde Ajustes."
            : backgroundMode === "saver"
              ? "Segundo plano en modo ahorro: el sistema envía batería y red cada 15 minutos o más."
              : "Segundo plano con ubicación: el teléfono reporta su ubicación cada 15 minutos y al moverse unos 200 m."}
        </Text>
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
  dashboardScroll: {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === "ios" ? 64 : 48,
    paddingBottom: 32,
  },
  dashboardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 22,
  },
  headerCopy: { flex: 1 },
  eyebrow: { color: colors.blue, fontSize: 10, fontWeight: "800", letterSpacing: 1.8 },
  greeting: { marginTop: 7, color: colors.text, fontSize: 25, fontWeight: "800" },
  headerHint: { marginTop: 4, color: colors.secondary, fontSize: 13 },
  logoutButton: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  logoutText: { color: colors.secondary, fontSize: 13, fontWeight: "600" },
  syncStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
    marginBottom: 8,
  },
  syncStatusText: { color: colors.muted, fontSize: 11 },
  syncNotice: { marginBottom: 8, color: colors.secondary, fontSize: 11, lineHeight: 16 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  settingsButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  settingsText: { color: colors.blue, fontSize: 13, fontWeight: "700" },
  deviceData: { marginTop: 8, color: colors.secondary, fontSize: 11, lineHeight: 16 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  onlineDot: { backgroundColor: colors.green },
  backgroundDot: { backgroundColor: colors.sky },
  offlineDot: { backgroundColor: colors.muted },
  listHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 28,
    marginBottom: 13,
  },
  sectionTitle: { color: colors.text, fontSize: 20, fontWeight: "700" },
  sectionSubtitle: { marginTop: 3, color: colors.muted, fontSize: 12 },
  listActions: { flexDirection: "row", alignItems: "center", gap: 7 },
  mapButton: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.surfaceRaised,
  },
  mapButtonText: { color: colors.blue, fontSize: 12, fontWeight: "700" },
  refreshButton: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  refreshText: { color: colors.blue, fontSize: 12, fontWeight: "700" },
  deviceCard: {
    marginBottom: 13,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 17,
    backgroundColor: colors.surface,
  },
  deviceHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  deviceTitleGroup: { flex: 1 },
  deviceType: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  deviceName: { marginTop: 6, color: colors.text, fontSize: 16, fontWeight: "700" },
  detailsToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  detailsToggleText: { color: colors.blue, fontSize: 12, fontWeight: "700" },
  detailsToggleIcon: { color: colors.blue, fontSize: 18, fontWeight: "600" },
  expandedDetails: { marginTop: 4 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 20,
  },
  onlinePill: { backgroundColor: "#064e3b" },
  backgroundPill: { backgroundColor: "#0c3a52" },
  offlinePill: { backgroundColor: colors.surfaceRaised },
  statusText: { fontSize: 10, fontWeight: "700" },
  onlineText: { color: colors.green },
  backgroundText: { color: colors.sky },
  offlineText: { color: colors.secondary },
  metrics: {
    gap: 12,
    marginTop: 17,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.background,
  },
  metric: { gap: 7 },
  metricHeading: { flexDirection: "row", justifyContent: "space-between" },
  metricLabel: { color: colors.secondary, fontSize: 11 },
  metricValue: { color: colors.text, fontSize: 11, fontWeight: "700" },
  track: { height: 5, overflow: "hidden", borderRadius: 5, backgroundColor: colors.border },
  fill: { height: "100%", borderRadius: 5 },
  lastSeen: { marginTop: 12, color: colors.muted, fontSize: 10 },
  emptyCard: {
    alignItems: "center",
    gap: 9,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.surface,
  },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: "700" },
  emptyDescription: { color: colors.secondary, fontSize: 12, lineHeight: 18, textAlign: "center" },
  privacyNote: { marginTop: 14, paddingHorizontal: 4, color: colors.muted, fontSize: 11, lineHeight: 16 },
  error: {
    marginTop: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: "#7f1d1d",
    borderRadius: 10,
    backgroundColor: "#3b1018",
    color: colors.red,
    fontSize: 13,
    lineHeight: 19,
  },
});
