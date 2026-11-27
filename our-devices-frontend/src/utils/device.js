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

export const formatDateTime = (value, fallback = "No disponible") => {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toLocaleString();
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
