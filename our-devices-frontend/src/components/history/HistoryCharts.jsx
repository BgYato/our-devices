import { useEffect, useMemo, useRef, useState } from "react";
import { LOCALE } from "../../utils/device";
import { formatDateTimeShort, formatDuration, GAP_MS } from "../../utils/history";

/*
 * Gráficas del historial en SVG, sin librerías. Paleta validada para la superficie oscura
 * (slate-900): una sola serie por gráfica (small multiples, un solo eje), la línea en el
 * azul de la serie 1 y el texto siempre en los grises del texto, nunca en el color del dato.
 */
const SERIES_COLOR = "#338ced";
const SURFACE = "#0f172a";
const GRID = "#1e293b";
const AXIS_TEXT = "#94a3b8";


const MARGIN = { top: 10, right: 10, bottom: 22, left: 38 };

const shortTime = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" });

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function timeTicks(from, to, count = 4) {
  const spanHours = (to - from) / 3_600_000;
  const format = (ms) => (spanHours <= 36 ? shortTime : shortDay).format(new Date(ms));
  return Array.from({ length: count + 1 }, (_, index) => {
    const value = from + ((to - from) * index) / count;
    return { value, label: format(value) };
  });
}

function XAxis({ from, to, x, y, width }) {
  const ticks = timeTicks(from, to, width < 360 ? 2 : 4);
  return ticks.map((tick, index) => (
    <text
      key={tick.value}
      x={x(tick.value)}
      y={y}
      fill={AXIS_TEXT}
      fontSize="10"
      textAnchor={index === 0 ? "start" : index === ticks.length - 1 ? "end" : "middle"}
    >
      {tick.label}
    </text>
  ));
}

function Tooltip({ left, top, width, children }) {
  // Se queda dentro del contenedor: a la izquierda del cursor cuando no cabe a la derecha.
  const flip = left > width - 170;
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 w-max max-w-[220px] rounded-lg border border-slate-700 bg-slate-950/95 px-2.5 py-1.5 text-xs text-slate-200 shadow-lg"
      style={{ left: flip ? left - 12 : left + 12, top, transform: flip ? "translateX(-100%)" : undefined }}
    >
      {children}
    </div>
  );
}

/**
 * Línea de una métrica en el tiempo, con cursor y tooltip. `points`: [{ time, value, sample }]
 * ordenados por tiempo; `value` null deja un hueco.
 */
export function MetricChart({ title, points, from, to, yMax, formatValue, describeSample, height = 150 }) {
  const [containerRef, width] = useWidth();
  const [hover, setHover] = useState(null);
  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotHeight = height - MARGIN.top - MARGIN.bottom;
  const x = (time) => MARGIN.left + ((time - from) / (to - from)) * plotWidth;
  const y = (value) => MARGIN.top + plotHeight - (value / yMax) * plotHeight;

  const valid = useMemo(() => points.filter((point) => point.value != null), [points]);
  const segments = useMemo(() => {
    const result = [];
    let current = [];
    for (const point of points) {
      const previous = current.at(-1);
      if (point.value == null || (previous && point.time - previous.time > GAP_MS)) {
        if (current.length) result.push(current);
        current = point.value == null ? [] : [point];
      } else {
        current.push(point);
      }
    }
    if (current.length) result.push(current);
    return result;
  }, [points]);

  const handleMove = (event) => {
    if (!valid.length) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const time = from + ((event.clientX - bounds.left - MARGIN.left) / plotWidth) * (to - from);
    let nearest = valid[0];
    for (const point of valid) {
      if (Math.abs(point.time - time) < Math.abs(nearest.time - time)) nearest = point;
    }
    setHover(nearest);
  };

  const gridValues = [0, yMax / 2, yMax];
  const latest = valid.at(-1);

  return (
    <figure className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-slate-200">{title}</span>
        <span className="text-[11px] text-slate-400">
          {latest ? `Último: ${formatValue(latest.value)}` : "Sin datos"}
        </span>
      </figcaption>
      <div ref={containerRef} className="relative">
        {width > 0 ? (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`${title}: ${valid.length} muestras${latest ? `, último valor ${formatValue(latest.value)}` : ""}.`}
            onPointerMove={handleMove}
            onPointerLeave={() => setHover(null)}
            className="block touch-none"
          >
            {gridValues.map((value) => (
              <g key={value}>
                <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(value)} y2={y(value)} stroke={GRID} strokeWidth="1" />
                <text x={MARGIN.left - 6} y={y(value) + 3} fill={AXIS_TEXT} fontSize="10" textAnchor="end">
                  {formatValue(value, true)}
                </text>
              </g>
            ))}
            <XAxis from={from} to={to} x={x} y={height - 6} width={width} />
            {segments.map((segment) =>
              segment.length === 1 ? (
                <circle key={segment[0].time} cx={x(segment[0].time)} cy={y(segment[0].value)} r="2.5" fill={SERIES_COLOR} />
              ) : (
                <path
                  key={segment[0].time}
                  d={segment.map((point, index) => `${index ? "L" : "M"}${x(point.time)},${y(point.value)}`).join("")}
                  fill="none"
                  stroke={SERIES_COLOR}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ),
            )}
            {hover ? (
              <g>
                <line x1={x(hover.time)} x2={x(hover.time)} y1={MARGIN.top} y2={MARGIN.top + plotHeight} stroke={AXIS_TEXT} strokeWidth="1" />
                <circle cx={x(hover.time)} cy={y(hover.value)} r="4.5" fill={SERIES_COLOR} stroke={SURFACE} strokeWidth="2" />
              </g>
            ) : null}
            {/* Área de captura más grande que la línea. */}
            <rect x={MARGIN.left} y={0} width={plotWidth} height={height} fill="transparent" />
          </svg>
        ) : (
          <div style={{ height }} />
        )}
        {hover ? (
          <Tooltip left={x(hover.time)} top={MARGIN.top} width={width}>
            <p className="font-semibold">{formatValue(hover.value)}</p>
            <p className="text-slate-400">{formatDateTimeShort(hover.time)}</p>
            {describeSample?.(hover.sample) ? <p className="text-slate-400">{describeSample(hover.sample)}</p> : null}
          </Tooltip>
        ) : null}
      </div>
    </figure>
  );
}

const END_REASONS = {
  disconnected: "avisó la desconexión",
  timeout: "dejó de enviar señales",
};

const NETWORK_NAMES = { WIFI: "Wi-Fi", ETHERNET: "Ethernet", CELLULAR: "Datos móviles" };

/** Franja con los períodos en que el dispositivo estuvo activo. */
export function ActivityTimeline({ sessions, from, to }) {
  const [containerRef, width] = useWidth();
  const [hover, setHover] = useState(null);
  const height = 46;
  const barY = 6;
  const barHeight = 16;
  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const x = (time) => MARGIN.left + ((time - from) / (to - from)) * plotWidth;

  const segments = sessions
    .map((session) => {
      const start = Math.max(from, session.start);
      const end = Math.min(to, session.end ?? to);
      return { ...session, clippedStart: start, clippedEnd: end };
    })
    .filter((session) => session.clippedEnd >= session.clippedStart);

  return (
    <div ref={containerRef} className="relative">
      {width > 0 ? (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`Actividad: ${segments.length} períodos activos en el rango.`}
          onPointerLeave={() => setHover(null)}
          className="block"
        >
          <rect x={MARGIN.left} y={barY} width={plotWidth} height={barHeight} rx="4" fill={GRID} />
          {segments.map((segment) => {
            const left = x(segment.clippedStart);
            const segmentWidth = Math.max(3, x(segment.clippedEnd) - left);
            return (
              <g key={segment.start} onPointerEnter={() => setHover(segment)}>
                {/* Área de captura más alta que la barra. */}
                <rect x={left - 2} y={0} width={segmentWidth + 4} height={barY * 2 + barHeight} fill="transparent" />
                <rect
                  x={left}
                  y={barY}
                  width={segmentWidth}
                  height={barHeight}
                  rx="4"
                  fill={SERIES_COLOR}
                  stroke={hover === segment ? "#e2e8f0" : SURFACE}
                  strokeWidth="2"
                />
              </g>
            );
          })}
          <XAxis from={from} to={to} x={x} y={height - 4} width={width} />
        </svg>
      ) : (
        <div style={{ height }} />
      )}
      {hover ? (
        <Tooltip left={x(hover.clippedStart)} top={barY + barHeight + 4} width={width}>
          <p className="font-semibold">
            Activo {formatDuration((hover.end ?? Date.now()) - hover.start)}
          </p>
          <p className="text-slate-400">Desde {formatDateTimeShort(hover.start)}</p>
          <p className="text-slate-400">
            {hover.end
              ? `Hasta ${formatDateTimeShort(hover.end)} · ${END_REASONS[hover.endReason] ?? "terminó"}`
              : "Sigue activo"}
          </p>
          {hover.connectionType ? (
            <p className="text-slate-400">Red: {NETWORK_NAMES[hover.connectionType] ?? hover.connectionType}</p>
          ) : null}
        </Tooltip>
      ) : null}
    </div>
  );
}
