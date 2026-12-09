import { LOCALE } from "./device";

/** Si entre dos muestras pasa más que esto, el equipo estuvo apagado: la línea se corta. */
export const GAP_MS = 15 * 60 * 1000;

const fullDateTime = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short" });

export const formatDateTimeShort = (ms) => fullDateTime.format(new Date(ms));

/** "45 min", "3 h 20 min", "2 d 4 h". */
export function formatDuration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days} d ${restHours} h` : `${days} d`;
}
