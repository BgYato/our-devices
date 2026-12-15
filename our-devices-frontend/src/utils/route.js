/**
 * Cálculos del recorrido de un dispositivo: distancia, paradas y rango de un día.
 * Los puntos llegan del backend en orden cronológico: { capturedAt, latitude, longitude, accuracyMeters, background }.
 */

/** Radio en el que se considera que el dispositivo sigue en el mismo sitio. */
export const STOP_RADIUS_METERS = 120;
/** Tiempo mínimo en un sitio para contarlo como parada. */
export const STOP_MIN_MS = 15 * 60 * 1000;
/** Sin puntos durante este tiempo, el recorrido se corta (el tramo no se dibuja ni se suma). */
export const ROUTE_GAP_MS = 2 * 60 * 60 * 1000;

const toRad = (value) => (value * Math.PI) / 180;

/** Distancia en metros entre dos puntos (haversine). */
export function distanceMeters(a, b) {
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

const time = (point) => new Date(point.capturedAt).getTime();

/**
 * Tramos continuos del recorrido: se corta donde pasan más de ROUTE_GAP_MS sin puntos
 * (teléfono apagado, sin señal...), para no dibujar una línea recta engañosa entre dos sitios.
 */
export function splitSegments(points) {
  const segments = [];
  let current = [];
  points.forEach((point, index) => {
    if (index > 0 && time(point) - time(points[index - 1]) > ROUTE_GAP_MS) {
      segments.push(current);
      current = [];
    }
    current.push(point);
  });
  if (current.length) segments.push(current);
  return segments;
}

/**
 * Distancia recorrida, sin contar el "temblor" de la ubicación: un salto menor que la precisión
 * de los dos puntos no es movimiento real.
 */
export function routeDistanceMeters(points) {
  let total = 0;
  for (const segment of splitSegments(points)) {
    for (let i = 1; i < segment.length; i += 1) {
      const step = distanceMeters(segment[i - 1], segment[i]);
      const noise = Math.max(segment[i - 1].accuracyMeters ?? 0, segment[i].accuracyMeters ?? 0);
      if (step > noise) total += step;
    }
  }
  return total;
}

/**
 * Paradas: tramos de puntos seguidos que se quedan dentro de STOP_RADIUS_METERS del primero
 * durante al menos STOP_MIN_MS. Devuelve { start, end, latitude, longitude, points } (centro promedio).
 */
export function detectStops(points) {
  const stops = [];
  let i = 0;
  while (i < points.length) {
    let j = i;
    while (
      j + 1 < points.length &&
      distanceMeters(points[i], points[j + 1]) <= STOP_RADIUS_METERS &&
      time(points[j + 1]) - time(points[j]) <= ROUTE_GAP_MS
    ) {
      j += 1;
    }
    const duration = time(points[j]) - time(points[i]);
    if (duration >= STOP_MIN_MS) {
      const group = points.slice(i, j + 1);
      stops.push({
        start: points[i].capturedAt,
        end: points[j].capturedAt,
        latitude: group.reduce((sum, point) => sum + point.latitude, 0) / group.length,
        longitude: group.reduce((sum, point) => sum + point.longitude, 0) / group.length,
        points: group.length,
      });
      i = j + 1;
    } else {
      i += 1;
    }
  }
  return stops;
}

/** Resumen para mostrar: distancia, primer y último punto, paradas. */
export function summarizeRoute(points) {
  if (!points.length) return { distanceMeters: 0, first: null, last: null, stops: [], segments: [] };
  return {
    distanceMeters: routeDistanceMeters(points),
    first: points[0],
    last: points.at(-1),
    stops: detectStops(points),
    segments: splitSegments(points),
  };
}

/** "850 m" o "12,4 km". */
export function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} km`;
}

/** Fecha local de hoy como "AAAA-MM-DD" (valor de un <input type="date">). */
export function todayValue(now = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Suma días a un "AAAA-MM-DD" (en hora local). */
export function shiftDay(value, days) {
  const [year, month, day] = value.split("-").map(Number);
  return todayValue(new Date(year, month - 1, day + days));
}

/** Rango [from, to) en ISO de un día local "AAAA-MM-DD". */
export function dayRange(value) {
  const [year, month, day] = value.split("-").map(Number);
  const from = new Date(year, month - 1, day);
  const to = new Date(year, month - 1, day + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}
