"""Formatos legibles para fechas y métricas (en español, sin depender del sistema)."""

from datetime import datetime, timezone

_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

NETWORK_LABELS = {"WIFI": "Wi-Fi", "ETHERNET": "Ethernet", "CELLULAR": "Datos móviles"}


def parse_datetime(value) -> datetime | None:
    """Acepta milisegundos desde época (formato por defecto de la API), ISO 8601 o datetime."""
    if value in (None, ""):
        return None
    try:
        if isinstance(value, datetime):
            date = value
        elif isinstance(value, (int, float)):
            date = datetime.fromtimestamp(value / 1000, tz=timezone.utc)
        else:
            text = str(value).strip().replace("Z", "+00:00")
            if text.isdigit():
                date = datetime.fromtimestamp(int(text) / 1000, tz=timezone.utc)
            else:
                date = datetime.fromisoformat(text)
    except (ValueError, OSError, OverflowError):
        return None
    if date.tzinfo is None:
        date = date.astimezone()  # hora local
    return date.astimezone()


def format_datetime(value, fallback: str = "Sin datos") -> str:
    date = parse_datetime(value)
    if not date:
        return fallback
    return f"{date.day} {_MONTHS[date.month - 1]} {date.year}, {date:%H:%M}"


def format_relative(value, fallback: str = "Sin datos") -> str:
    """"hace un momento", "hace 5 min", "hace 2 h", "ayer", "hace 3 días" o la fecha."""
    date = parse_datetime(value)
    if not date:
        return fallback
    seconds = max(0, int((datetime.now().astimezone() - date).total_seconds()))
    if seconds < 45:
        return "hace un momento"
    if seconds < 3600:
        return f"hace {max(1, round(seconds / 60))} min"
    if seconds < 86_400:
        return f"hace {round(seconds / 3600)} h"
    days = round(seconds / 86_400)
    if days == 1:
        return "ayer"
    if days < 7:
        return f"hace {days} días"
    return format_datetime(date)


def format_percent(value) -> str | None:
    return None if value is None else f"{round(float(value))}%"


def format_gb(megabytes) -> str | None:
    return None if megabytes is None else f"{megabytes / 1024:.1f} GB"
