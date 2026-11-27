import { Circle, CircleMarker, MapContainer } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import OsmTileLayer from "./OsmTileLayer";

// Por encima de esto el círculo de precisión cubre una región entera y no aporta.
const MAX_ACCURACY_CIRCLE_METERS = 50_000;

function initialZoom(accuracyMeters) {
  if (accuracyMeters == null) return 15;
  if (accuracyMeters > 10_000) return 10;
  if (accuracyMeters > 1_000) return 13;
  return 16;
}

/**
 * Mapa de un solo dispositivo. Se monta de nuevo solo al cambiar de dispositivo
 * (key en el padre), así las actualizaciones de posición mueven el marcador sin
 * perder el zoom ni el encuadre que haya elegido el usuario.
 */
export default function DeviceLocationMap({ latitude, longitude, accuracyMeters, online }) {
  const center = [latitude, longitude];

  return (
    <MapContainer
      center={center}
      zoom={initialZoom(accuracyMeters)}
      scrollWheelZoom
      className="absolute inset-0 h-full w-full"
    >
      <OsmTileLayer />
      {accuracyMeters != null && accuracyMeters <= MAX_ACCURACY_CIRCLE_METERS ? (
        <Circle
          center={center}
          radius={accuracyMeters}
          pathOptions={{ color: "#38bdf8", weight: 1, fillOpacity: 0.12 }}
        />
      ) : null}
      <CircleMarker
        center={center}
        radius={9}
        pathOptions={{
          color: "#ffffff",
          fillColor: online ? "#34d399" : "#94a3b8",
          fillOpacity: 0.95,
          weight: 2,
        }}
      />
    </MapContainer>
  );
}
