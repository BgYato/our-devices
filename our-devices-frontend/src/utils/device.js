/** Utilidades compartidas para mostrar dispositivos en el panel, el detalle y el mapa. */

export const isOnline = (device) =>
  device?.status
    ? String(device.status).toLowerCase() === "online"
    : Boolean(device?.isOnline);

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
