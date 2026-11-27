import { TileLayer } from "react-leaflet";

/** Capa base de OpenStreetMap (el dominio debe estar permitido en la CSP de nginx). */
export default function OsmTileLayer() {
  return (
    <TileLayer
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      maxZoom={19}
    />
  );
}
