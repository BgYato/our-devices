import { useEffect, useState } from "react";

/** Publicado por build.py del cliente en client-releases/ del servidor (nginx: /downloads/client/). */
const FEED = "/downloads/client/latest.json";
const FILE_NAME = /^[A-Za-z0-9._-]+\.zip$/;

/**
 * Enlace para descargar la app de escritorio para Windows, con su versión. No muestra nada si el
 * servidor aún no publica versiones o si no hay build para Windows.
 */
export default function DesktopAppDownload() {
  const [release, setRelease] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(FEED, { signal: controller.signal, cache: "no-cache" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const build = data?.builds?.["windows-amd64"];
        if (typeof data?.version === "string" && FILE_NAME.test(build?.file ?? "")) {
          setRelease({ version: data.version, file: build.file, size: build.size });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  if (!release) return null;
  const sizeMb = Number.isFinite(release.size) ? ` · ${Math.round(release.size / (1024 * 1024))} MB` : "";

  return (
    <a
      href={`/downloads/client/${release.file}`}
      download
      className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-blue-300 transition hover:text-blue-200"
    >
      <span aria-hidden="true">⬇</span>
      Descargar app de escritorio (Windows) · v{release.version}
      <span className="text-slate-500">{sizeMb}</span>
    </a>
  );
}
