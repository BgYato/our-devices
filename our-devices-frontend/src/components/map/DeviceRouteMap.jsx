import { useEffect } from "react";
import { CircleMarker, MapContainer, Polyline, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import OsmTileLayer from "./OsmTileLayer";

const shortTime = new Intl.DateTimeFormat("es-CO", { timeStyle: "short" });
const formatShort = (value) => shortTime.format(new Date(value));

/** Encuadra el recorrido completo al cargarlo (cambia la clave cuando cambia el día). */
function FitRoute({ points, fitKey }) {
  const map = useMap();
  useEffect(() => {
    if (!points.length) return undefined;
    // Al montarse, el contenedor aún no tiene su tamaño final: se espera un cuadro y se recalcula.
    const frame = requestAnimationFrame(() => {
      map.invalidateSize();
      if (points.length === 1) {
        map.setView([points[0].latitude, points[0].longitude], 16);
        return;
      }
      map.fitBounds(
        points.map((point) => [point.latitude, point.longitude]),
        { padding: [28, 28], maxZoom: 17 },
      );
    });
    return () => cancelAnimationFrame(frame);
    // Solo al cambiar de recorrido: las actualizaciones no deben mover el encuadre del usuario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, map]);
  return null;
}

/** Centra el mapa en lo que se elija en la línea de tiempo. */
function FlyTo({ target }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo([target.latitude, target.longitude], Math.max(map.getZoom(), 16), { duration: 0.6 });
  }, [target, map]);
  return null;
}

/**
 * Recorrido en el mapa: un trazo por tramo continuo, un punto por posición (con la hora al pasar
 * el mouse), las paradas resaltadas, y el inicio (verde) y el final (azul) marcados.
 */
export default function DeviceRouteMap({ points, segments, stops, fitKey, focus }) {
  const first = points[0];
  const last = points.at(-1);

  return (
    <MapContainer
      center={[first.latitude, first.longitude]}
      zoom={15}
      // Pasos de un cuarto: con zoom entero, el recorrido suele quedar mucho más pequeño que el mapa.
      zoomSnap={0.25}
      scrollWheelZoom
      className="absolute inset-0 h-full w-full"
    >
      <OsmTileLayer />
      <FitRoute points={points} fitKey={fitKey} />
      <FlyTo target={focus} />

      {segments.map((segment) => (
        <Polyline
          key={`line-${segment[0].capturedAt}`}
          positions={segment.map((point) => [point.latitude, point.longitude])}
          pathOptions={{ color: "#3b82f6", weight: 4, opacity: 0.85, lineJoin: "round" }}
        />
      ))}

      {points.map((point) => (
        <CircleMarker
          key={`point-${point.capturedAt}`}
          center={[point.latitude, point.longitude]}
          radius={3}
          pathOptions={{ color: "#bfdbfe", weight: 1, fillColor: "#1d4ed8", fillOpacity: 1 }}
        >
          <Tooltip direction="top" offset={[0, -4]}>
            {formatShort(point.capturedAt)}
            {point.accuracyMeters != null ? ` · ±${Math.round(point.accuracyMeters)} m` : ""}
          </Tooltip>
        </CircleMarker>
      ))}

      {stops.map((stop, index) => (
        <CircleMarker
          key={`stop-${stop.start}`}
          center={[stop.latitude, stop.longitude]}
          radius={10}
          pathOptions={{ color: "#ffffff", weight: 2, fillColor: "#f59e0b", fillOpacity: 0.95 }}
        >
          <Tooltip direction="top" offset={[0, -8]}>
            Parada {index + 1}: {formatShort(stop.start)} – {formatShort(stop.end)}
          </Tooltip>
        </CircleMarker>
      ))}

      <CircleMarker
        center={[first.latitude, first.longitude]}
        radius={8}
        pathOptions={{ color: "#ffffff", weight: 2, fillColor: "#10b981", fillOpacity: 1 }}
      >
        <Tooltip direction="top" offset={[0, -6]} permanent={points.length > 1}>
          Inicio · {formatShort(first.capturedAt)}
        </Tooltip>
      </CircleMarker>
      {points.length > 1 ? (
        <CircleMarker
          center={[last.latitude, last.longitude]}
          radius={8}
          pathOptions={{ color: "#ffffff", weight: 2, fillColor: "#3b82f6", fillOpacity: 1 }}
        >
          <Tooltip direction="top" offset={[0, -6]} permanent>
            Fin · {formatShort(last.capturedAt)}
          </Tooltip>
        </CircleMarker>
      ) : null}
    </MapContainer>
  );
}
