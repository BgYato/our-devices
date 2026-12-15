/** Utilidades compartidas para mostrar dispositivos en el panel, el detalle y el mapa. */

/**
 * "online": reporta en primer plano. "background": un móvil que reporta desde segundo plano
 * (cada 15 min o más). "offline": sin señales recientes.
 */
export const getPresence = (device) => {
  const status = device?.status ? String(device.status).toLowerCase() : null;
  if (status === "online" || status === "background") return status;
  if (status) return "offline";
  return device?.isOnline ? "online" : "offline";
};

/** Activo: en línea o reportando desde segundo plano. */
export const isOnline = (device) => getPresence(device) !== "offline";

export const PRESENCE_STYLES = {
  online: {
    label: "En línea",
    dot: "bg-emerald-400",
    pill: "bg-emerald-400/10 text-emerald-300 ring-1 ring-emerald-400/20",
    markerColor: "#34d399",
  },
  background: {
    label: "Segundo plano",
    dot: "bg-sky-400",
    pill: "bg-sky-400/10 text-sky-300 ring-1 ring-sky-400/20",
    markerColor: "#38bdf8",
  },
  offline: {
    label: "Desconectado",
    dot: "bg-slate-400",
    pill: "bg-slate-700/70 text-slate-300 ring-1 ring-slate-600",
    markerColor: "#94a3b8",
  },
};

export const getPresenceStyle = (device) => PRESENCE_STYLES[getPresence(device)];

export const getDeviceName = (device) =>
  device?.customName || device?.name || device?.hostname || "Sin nombre";

export const getBatteryLevel = (device) =>
  device?.telemetry?.batteryLevel ?? device?.batteryLevel ?? null;

export const getDeviceType = (device) => {
  if (device?.deviceTypeName) return device.deviceTypeName;
  const osName = device?.osName?.toLowerCase() ?? "";
  if (["android", "ios"].some((name) => osName.includes(name))) return "Móvil";
  return getBatteryLevel(device) != null ? "Laptop" : "Escritorio";
};

// Formato fijo en español de Colombia, sin depender del idioma del navegador.
export const LOCALE = "es-CO";

const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short" });
const timeFormat = new Intl.DateTimeFormat(LOCALE, { timeStyle: "medium" });
const relativeFormat = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });

const toDate = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const formatDateTime = (value, fallback = "No disponible") => {
  const date = toDate(value);
  return date ? dateTimeFormat.format(date) : fallback;
};

export const formatTime = (value, fallback = "") => {
  const date = toDate(value);
  return date ? timeFormat.format(date) : fallback;
};

/** "hace un momento", "hace 5 minutos", "hace 2 horas", "ayer"... y la fecha si pasó más de una semana. */
export const formatRelative = (value, fallback = "No disponible", now = Date.now()) => {
  const date = toDate(value);
  if (!date) return fallback;
  // Una fecha "futura" solo puede venir de relojes desfasados: se trata como ahora.
  const seconds = Math.min(0, Math.round((date.getTime() - now) / 1000));
  const abs = Math.abs(seconds);
  if (abs < 45) return "hace un momento";
  if (abs < 3600) return relativeFormat.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return relativeFormat.format(Math.round(seconds / 3600), "hour");
  if (abs < 7 * 86_400) return relativeFormat.format(Math.round(seconds / 86_400), "day");
  return dateTimeFormat.format(date);
};

export const formatStorage = (megabytes) =>
  megabytes == null ? null : `${(megabytes / 1024).toFixed(1)} GB`;

export const formatPercent = (value) => (value == null ? null : `${Math.round(value)}%`);

/** Coordenadas válidas del último reporte, o null si no hay ubicación utilizable. */
export const getLocation = (device) => {
  const telemetry = device?.telemetry;
  if (telemetry?.latitude == null || telemetry?.longitude == null) return null;

  const latitude = Number(telemetry.latitude);
  const longitude = Number(telemetry.longitude);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  return { latitude, longitude };
};

/** En línea primero y, dentro de cada grupo, por nombre. */
export const sortDevices = (devices) =>
  [...devices].sort(
    (first, second) =>
      Number(isOnline(second)) - Number(isOnline(first)) ||
      getDeviceName(first).localeCompare(getDeviceName(second), "es")
  );

/** El equipo tiene el agente de acceso remoto (MeshCentral) y su dueño lo permite. */
export const hasRemoteAccess = (device) => device?.remoteAccessEnabled === true;

/** Nombres de los tipos de red que envían el móvil (expo-network) y el cliente de escritorio. */
const NETWORK_NAMES = {
  WIFI: "Wi-Fi",
  ETHERNET: "Ethernet",
  CELLULAR: "Datos móviles",
  BLUETOOTH: "Bluetooth",
  VPN: "VPN",
  WIMAX: "WiMAX",
  NONE: "Sin conexión",
  UNKNOWN: "Desconocida",
  OTHER: "Otra",
};

export const formatNetworkType = (type) => (type ? (NETWORK_NAMES[String(type).toUpperCase()] ?? type) : null);

/**
 * Red completa de la telemetría: "Wi-Fi · Casa" o "Datos móviles · 4G · Claro · señal 3/4".
 * fallbackType se usa si no llega el tipo (dispositivos que solo envían el SSID).
 */
export const formatNetwork = (telemetry, fallbackType = null) => {
  if (!telemetry) return null;
  const type = formatNetworkType(telemetry.networkType) ?? (telemetry.wifiSsid ? fallbackType : null);
  const parts = [
    type,
    telemetry.wifiSsid,
    telemetry.cellularGeneration,
    telemetry.cellularOperator,
    telemetry.cellularSignalLevel != null ? `señal ${telemetry.cellularSignalLevel}/4` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
};
